// Real Wi-Fi mode, slice 3: real outbound transport. Plan docs/notes/real-mode-plan-2026-11-29.md rev 3,
// section 4: explicit per-connection TLS config, bundled-roots SecureContext, DNS validation and peer
// pinning through the policy engine, manual redirect chain, decode caps, abort with late-delivery
// suppression. Nothing here is reachable from firmware yet (slice 5 wires it); 'real' is still refused.
import * as net from 'node:net';
import * as tls from 'node:tls';
import * as dns from 'node:dns/promises';
import * as zlib from 'node:zlib';
import {
  LIMITS, NetMethod, OriginGrant, methodAllowed, originKey, parseHttpsUrl, validateAnswerSet, redirectPlan, checkDeclaredSizes,
} from '../simulation/realmode/netPolicy';

/** The pinned Node major this bridge release is tested against. Startup refuses anything else. */
export const PINNED_NODE_MAJOR = 22;
export function assertPinnedNode(version: string = process.version): void {
  const major = Number(/^v?(\d+)/.exec(version)?.[1]);
  if (major !== PINNED_NODE_MAJOR) throw new Error(`bridge requires pinned Node ${PINNED_NODE_MAJOR}.x, found ${version}`);
}

/**
 * The bridge's dedicated TLS trust: the bundled Mozilla roots, captured ONCE at startup into a
 * SecureContext used only by the bridge. tls.rootCertificates is a static snapshot taken at process
 * start - NODE_EXTRA_CA_CERTS and system-CA flags never reach it, and rejectUnauthorized is set
 * explicitly per connection, so NODE_TLS_REJECT_UNAUTHORIZED=0 cannot disable verification.
 * (nodejs.org/api/tls.html, nodejs.org/api/cli.html; env-proof test in bridgeTransport.test.ts.)
 */
let sharedContext: tls.SecureContext | null = null; // built ONCE: one context per bridge, never per request
export function createBridgeSecureContext(): tls.SecureContext {
  return (sharedContext ??= tls.createSecureContext({ ca: tls.rootCertificates as unknown as string[] }));
}

export interface DialTarget { ip: string; port: number; servername: string }
export type Dial = (t: DialTarget, signal?: AbortSignal) => Promise<net.Socket | tls.TLSSocket>;

/**
 * The production dial's TLS options, extracted for direct testing (QA2). TCP goes to the
 * engine-validated IP; SNI and certificate identity are the ORIGINAL allowlisted host. An
 * IP-literal host must not be sent as SNI (Node rules), but identity is still verified against
 * the IP via an explicit checkServerIdentity. rejectUnauthorized is always explicit.
 */
export function dialOptions(ip: string, port: number, servername: string, ctx: tls.SecureContext): tls.ConnectionOptions {
  const host = servername.replace(/^\[|\]$/g, ''); // brackets belong to URL syntax, not SNI
  const literal = net.isIP(host) !== 0;
  return {
    host: ip,
    port,
    ...(literal
      ? { checkServerIdentity: (_h: string, cert: tls.PeerCertificate) => tls.checkServerIdentity(host, cert) } // no SNI for IP literals
      : { servername: host }),
    secureContext: ctx,
    rejectUnauthorized: true, // explicit: env vars cannot turn this off
    minVersion: 'TLSv1.2',
    ALPNProtocols: ['http/1.1'],
  };
}

export interface TransportOptions {
  grants: readonly OriginGrant[];
  secureContext?: tls.SecureContext;   // default: createBridgeSecureContext()
  resolve?: (host: string) => Promise<string[]>; // DNS seam for tests
  dial?: Dial;                          // socket seam for tests (policy denies private IPs; fixtures inject here)
  now?: () => number;
  signal?: AbortSignal;
  wallMs?: number; // test seam for the wall-clock budget; production uses LIMITS.wallMs
}

export type TransportError = { ok: false; code: 'blocked' | 'timeout' | 'tls' | 'dns' | 'no-network' | 'aborted'; reason: string };
export type TransportResult = { ok: true; status: number; headers: Record<string, string>; body: Buffer } | TransportError;

const DEFAULT_TIMEOUT_MS = LIMITS.wallMs;
/** A failure reason is text that ends up in user-visible notices, and a TLS error can embed peer-controlled text
 * (certificate names). Every control (Cc), format (Cf: bidi, zero-width, tag characters, soft hyphen), the combining grapheme joiner and Mongolian variation selectors, line and
 * paragraph separator, lone surrogate, private-use and unassigned code point becomes "?", then the text is cut at 120
 * CODE POINTS (never inside a surrogate pair). */
const SAFE_REASON_SOURCE = '[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Cs}\\p{Co}\\p{Cn}\\u034f\\u180b-\\u180f]';
/** Fresh regex per caller: one shared /gu object would carry lastIndex between unrelated uses (v2). */
export const safeReasonPattern = (): RegExp => new RegExp(SAFE_REASON_SOURCE, 'gu');
export function safeReason(raw: unknown): string {
  const t = typeof raw === 'string' ? raw : 'failed';
  return Array.from(t.replace(safeReasonPattern(), '?')).slice(0, 120).join('');
}

/** Open the pinned-peer TLS socket: TCP to the engine-validated IP, SNI/identity = original host. */
async function defaultDial(ctx: tls.SecureContext): Promise<Dial> {
  return (t, signal) => new Promise((resolve, reject) => {
    const s = tls.connect(dialOptions(t.ip, t.port, t.servername, ctx)); // direct; no agent, no env proxy
    const onAbort = () => { s.destroy(); reject(new Error('aborted during dial')); }; // abort cancels an in-flight dial
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => signal?.removeEventListener('abort', onAbort);
    s.on('secureConnect', () => { done(); resolve(s); });
    s.on('error', (e) => { done(); reject(e); });
  });
}

function readHead(socket: net.Socket, deadline: number, now: () => number, initial: Buffer = Buffer.alloc(0)): Promise<{ status: number; headers: Record<string, string>; rest: Buffer }> {
  return new Promise((resolve, reject) => {
    let buf = initial;
    const onData = (d: Buffer) => {
      buf = buf.length === 0 ? d : Buffer.concat([buf, d]);
      const idx = buf.indexOf('\r\n\r\n');
      // The cap measures the HEADER BLOCK: while the terminator is out of view the buffered bytes
      // are all headers; once it is found, the block ends there. A fast peer's first segment carries
      // headers plus body, so the buffered length alone is never the measure.
      if (idx < 0 && buf.length > LIMITS.headerBytes) { cleanup(); reject(new Error('response headers past the 16 KiB cap')); return; }
      if (idx >= 0 && idx + 4 > LIMITS.headerBytes) { cleanup(); reject(new Error('response headers past the 16 KiB cap')); return; }
      if (idx < 0) { if (now() > deadline) { cleanup(); reject(new Error('timeout')); } return; }
      cleanup();
      const lines = buf.subarray(0, idx).toString('latin1').split('\r\n');
      const status = Number(/^HTTP\/1\.[01] (\d+)/.exec(lines[0])?.[1]);
      if (!Number.isInteger(status)) { reject(new Error('malformed status line')); return; }
      const headers: Record<string, string> = {};
      let clCount = 0;
      for (const line of lines.slice(1)) {
        const c = line.indexOf(':');
        if (c <= 0) continue;
        const name = line.slice(0, c).trim().toLowerCase();
        const value = line.slice(c + 1).trim();
        if (name === 'content-length') {
          clCount++;
          if (!/^\d+$/.test(value)) { reject(new Error('non-numeric content-length')); return; }
        }
        headers[name] = value;
      }
      if (clCount > 1) { reject(new Error('duplicate content-length')); return; } // smuggling ambiguity
      resolve({ status, headers, rest: buf.subarray(idx + 4) });
    };
    const onErr = (e: Error) => { cleanup(); reject(e); };
    const onClose = () => { cleanup(); reject(new Error('connection closed during headers')); }; // abort/timeout destroy lands here
    const cleanup = () => { socket.off('data', onData); socket.off('error', onErr); socket.off('close', onClose); };
    socket.on('data', onData);
    socket.on('error', onErr);
    socket.on('close', onClose);
    if (buf.length > 0) onData(Buffer.alloc(0)); // the initial buffer may already hold a full head (1xx chaining)
  });
}

/** One request to one URL (no redirects). DNS -> engine validation -> pinned-peer TLS -> capped read. */
export async function requestOnce(url: string, method: NetMethod, opts: TransportOptions): Promise<TransportResult & { redirect?: { status: number; location: string } }> {
  const now = opts.now ?? (() => Date.now());
  const parsed = parseHttpsUrl(url); // strict prechecks + real serializer; we send EXACTLY parsed.href's path
  if (!parsed.ok) return { ok: false, code: 'blocked', reason: parsed.reason };
  const METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']); // runtime allowlist before the request line
  if (!METHODS.has(method)) return { ok: false, code: 'blocked', reason: 'method not in the runtime allowlist' };
  if (opts.signal?.aborted) return { ok: false, code: 'aborted', reason: 'aborted before connect' };

  const wallMs = opts.wallMs ?? DEFAULT_TIMEOUT_MS;
  const deadline = now() + wallMs;
  type R = TransportResult & { redirect?: { status: number; location: string } };
  let socket: net.Socket | tls.TLSSocket | undefined;
  let timedOut = false;
  const guard = (): R | null => { // stage transitions: a settled timeout/abort stops all late work
    if (timedOut) return { ok: false, code: 'timeout', reason: 'wall clock past the request budget' };
    if (opts.signal?.aborted) return { ok: false, code: 'aborted', reason: 'aborted by revoke/timeout' };
    return null;
  };

  const inner = async (): Promise<R> => {
    let ips: string[];
    try { ips = opts.resolve ? await opts.resolve(parsed.origin.host) : await dns.lookup(parsed.origin.host, { all: true, verbatim: true }).then((r) => r.map((x) => x.address)); }
    catch { return guard() ?? { ok: false, code: 'dns', reason: 'resolution failed' }; }
    { const g = guard(); if (g) return g; }
    const valid = validateAnswerSet(ips); // engine: public unicast only, whole set must pass
    if (!valid.ok) return { ok: false, code: 'blocked', reason: `DNS answer refused (${valid.class})` };
    const ip = ips[0];

    const ctx = opts.secureContext ?? createBridgeSecureContext();
    const dial = opts.dial ?? (await defaultDial(ctx));

    try { socket = await dial({ ip, port: parsed.origin.port, servername: parsed.origin.host.replace(/^\[|\]$/g, '') }, opts.signal); }
    catch (e) { return guard() ?? { ok: false, code: 'tls', reason: safeReason((e as Error).message) }; }
    { const g = guard(); if (g) { socket.destroy(); return g; } }

    const onAbort = () => socket?.destroy();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const host = parsed.origin.port === 443 ? parsed.origin.host : `${parsed.origin.host}:${parsed.origin.port}`;
      const reqPath = parsed.path.split('#')[0]; // fragments are client-side: never on the wire
      const reqHead =
        `${method} ${reqPath} HTTP/1.1\r\nHost: ${host}\r\n` +
        'User-Agent: circuit-studio-bridge/0\r\nAccept-Encoding: gzip, deflate, br\r\nConnection: close\r\n\r\n';
      const sent = await new Promise<boolean>((resolve) => socket!.write(reqHead, () => resolve(true)));
      if (!sent) return { ok: false, code: 'no-network', reason: 'write failed' };

      let head: { status: number; headers: Record<string, string>; rest: Buffer };
      try {
        head = await readHead(socket, deadline, now);
        let informational = 0;
        while (head.status >= 100 && head.status < 200) { // 1xx is never the final answer, and never endless
          if (++informational > 8) { socket.destroy(); return { ok: false, code: 'blocked', reason: 'too many 1xx responses' }; }
          head = await readHead(socket, deadline, now, head.rest);
        }
      } catch (e) {
        socket.destroy();
        const g = guard(); if (g) return g;
        const m = (e as Error).message;
        const code: TransportError['code'] = m === 'timeout' ? 'timeout' : m.includes('closed') ? 'no-network' : 'blocked';
        return { ok: false, code, reason: safeReason(m) };
      }
      if ([301, 302, 303, 307, 308].includes(head.status) && typeof head.headers.location === 'string') {
        socket.destroy();
        return { ok: true, status: head.status, headers: head.headers, body: Buffer.alloc(0), redirect: { status: head.status, location: head.headers.location } };
      }
      // HEAD and 204/304 carry no body: succeed immediately, whatever the headers claim.
      if (method === 'HEAD' || head.status === 204 || head.status === 304) { socket.destroy(); return { ok: true, status: head.status, headers: head.headers, body: Buffer.alloc(0) }; }

      const sizeCheck = checkDeclaredSizes({ bodyBytes: 0, headerBytes: LIMITS.headerBytes, responseBytes: Number(head.headers['content-length'] ?? 0) || 0 });
      if (!sizeCheck.ok) { socket.destroy(); return { ok: false, code: 'blocked', reason: `declared ${sizeCheck.field} over cap` }; }

      // Framing: exactly one delimiter. A response carrying BOTH content-length and transfer-encoding
      // is a request-smuggling ambiguity: refuse it. The only supported transfer-encoding is chunked.
      const te = (head.headers['transfer-encoding'] ?? '').toLowerCase();
      if (te && te !== 'chunked') { socket.destroy(); return { ok: false, code: 'blocked', reason: 'unexpected transfer-encoding' }; }
      if (te === 'chunked' && head.headers['content-length'] !== undefined) { socket.destroy(); return { ok: false, code: 'blocked', reason: 'content-length with chunked transfer-encoding (ambiguous framing)' }; }
      const chunked = te === 'chunked';
      // A declared length DELIMITS the body: short = early close, long = blocked (QA1).
      const expected = head.headers['content-length'] !== undefined ? Number(head.headers['content-length']) : undefined;

      // Body: streamed decode with byte and ratio caps. Late delivery after abort is suppressed:
      // an aborted socket is destroyed above and its data events stop here.
      const encoding = (head.headers['content-encoding'] ?? 'identity').toLowerCase();
      if (!['identity', 'gzip', 'deflate', 'br'].includes(encoding)) { socket.destroy(); return { ok: false, code: 'blocked', reason: 'unexpected content-encoding' }; }
      const decoder = encoding === 'gzip' ? zlib.createGunzip() : encoding === 'deflate' ? zlib.createInflate() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
      let wire = 0;    // raw bytes off the socket, chunk framing included
      let bodyWire = 0; // de-framed bytes, what content-length counts
      let decoded = 0; // bytes after decompression
      const chunks: Buffer[] = [];
      const done = new Promise<TransportResult>((resolve) => {
        let bodyDone = false;   // success delivered
        let endedSeen = false;  // the wire side delivered a complete body (socket end, terminal chunk, or full declared length)
        const settleCode = (): TransportError['code'] => timedOut ? 'timeout' : opts.signal?.aborted ? 'aborted' : 'no-network';
        const fail = (code: TransportError['code'], reason: string) => { decoder?.destroy(); socket!.destroy(); resolve({ ok: false, code, reason }); };
        const succeed = () => { bodyDone = true; resolve({ ok: true, status: head.status, headers: head.headers, body: Buffer.concat(chunks) }); };
        const onDecoded = (d: Buffer) => {
          decoded += d.length;
          if (decoded > LIMITS.responseBytes || decoded > Math.max(4096, wire * 32)) { decoder?.destroy(); socket!.destroy(); resolve({ ok: false, code: 'blocked', reason: 'decoded cap or 32:1 ratio tripped' }); return; } // decoder STOPS on the trip (QA1)
          chunks.push(d);
        };
        const finishBody = () => {
          endedSeen = true;
          if (expected !== undefined && bodyWire < expected) { fail('no-network', 'connection closed early'); return; } // short of the declared length
          if (decoder) decoder.end(); else succeed(); // decoder 'end'/'error' settles from here
        };
        const onBody = (d: Buffer) => {
          bodyWire += d.length;
          if (expected !== undefined && bodyWire > expected) { fail('blocked', 'body past declared content-length'); return; }
          if (decoder) decoder.write(d); else onDecoded(d);
          if (expected !== undefined && bodyWire === expected) { finishBody(); socket!.destroy(); } // declared length delimits: done without waiting for FIN
        };
        // Chunked de-framing (RFC 9112 7.1): size line, data + trailing CRLF, terminal chunk + trailers.
        let cbuf: Buffer = Buffer.alloc(0);
        let cstate: 'size' | 'data' | 'trailers' | 'done' = 'size';
        let csize = 0;
        const feedChunked = (d: Buffer): void => {
          cbuf = cbuf.length === 0 ? d : Buffer.concat([cbuf, d]);
          for (;;) {
            if (cstate === 'done') return;
            if (cstate === 'size') {
              const nl = cbuf.indexOf('\r\n');
              if (nl < 0) { if (cbuf.length > 64) { fail('blocked', 'chunk size line over 64 bytes'); cstate = 'done'; } return; }
              const line = cbuf.subarray(0, nl).toString('latin1').split(';')[0].trim(); // chunk extensions ignored
              if (!/^[0-9a-fA-F]{1,13}$/.test(line)) { fail('blocked', 'malformed chunk size'); cstate = 'done'; return; }
              csize = parseInt(line, 16);
              if (csize > LIMITS.responseBytes) { fail('blocked', 'declared chunk over the 1 MiB cap'); cstate = 'done'; return; }
              cbuf = cbuf.subarray(nl + 2);
              cstate = csize === 0 ? 'trailers' : 'data';
              continue;
            }
            if (cstate === 'data') {
              if (cbuf.length < csize + 2) return; // data + trailing CRLF not all here yet
              if (cbuf[csize] !== 13 || cbuf[csize + 1] !== 10) { fail('blocked', 'chunk missing its trailing CRLF'); cstate = 'done'; return; }
              onBody(cbuf.subarray(0, csize));
              if (endedSeen) { cstate = 'done'; return; }
              cbuf = cbuf.subarray(csize + 2);
              cstate = 'size';
              continue;
            }
            // trailers: lines until the empty one; bounded by the header cap
            if (cbuf.indexOf('\r\n') === 0 || cbuf.includes('\r\n\r\n')) { cstate = 'done'; finishBody(); socket!.destroy(); return; }
            if (cbuf.length > LIMITS.headerBytes) { fail('blocked', 'trailers over the header cap'); cstate = 'done'; return; }
            return;
          }
        };
        decoder?.on('data', onDecoded);
        decoder?.on('error', () => fail('blocked', 'decode failed'));
        decoder?.on('end', succeed);
        const onRaw = (d: Buffer) => {
          wire += d.length;
          if (wire > LIMITS.responseBytes) { fail('blocked', 'wire bytes past the 1 MiB cap'); return; }
          if (now() > deadline) { fail('timeout', 'wall clock past the request budget'); return; }
          if (chunked) feedChunked(d); else onBody(d);
        };
        socket!.on('data', (d) => { if (!opts.signal?.aborted && !endedSeen) onRaw(d); }); // hygiene: the outer race settles the result first; this only stops late side effects in the orphaned inner run (result-invisible: its mutant survives)
        socket!.on('end', () => {
          if (chunked) { if (cstate !== 'done') fail(settleCode() === 'aborted' ? 'aborted' : 'no-network', 'connection closed mid-chunked-body'); return; }
          finishBody();
        });
        socket!.on('error', () => fail(settleCode(), opts.signal?.aborted ? 'aborted by revoke/timeout' : 'socket error'));
        // Close settles failure ONLY when no complete body was seen: a decoded body may finish after
        // 'end' while the socket is closing, so 'close' alone never overrides an in-flight success.
        socket!.on('close', () => { if (!bodyDone && !endedSeen) resolve({ ok: false, code: settleCode(), reason: opts.signal?.aborted || timedOut ? (timedOut ? 'wall clock past the request budget' : 'aborted by revoke/timeout') : 'connection closed early' }); });
        if (head.rest.length > 0) onRaw(head.rest); // bytes that arrived with the headers
      });
      return await done;
    } finally {
      opts.signal?.removeEventListener('abort', onAbort);
    }
  };

  // The wall clock and the abort signal settle the request from ANY stage: DNS, dial, head, body.
  return await new Promise<R>((resolve) => {
    const timer = setTimeout(() => { timedOut = true; try { socket?.destroy(); } catch { /* gone */ } resolve({ ok: false, code: 'timeout', reason: 'wall clock past the request budget' }); }, wallMs);
    timer.unref?.();
    const onAbort = () => { try { socket?.destroy(); } catch { /* gone */ } resolve({ ok: false, code: 'aborted', reason: 'aborted by revoke/timeout' }); };
    opts.signal?.addEventListener('abort', onAbort, { once: true }); // registered BEFORE any await: abort during DNS/dial settles too
    void inner().then((r) => { clearTimeout(timer); opts.signal?.removeEventListener('abort', onAbort); resolve(r); });
  });
}

/** Full fetch with the engine's manual redirect chain (max LIMITS.maxRedirects, grant-checked per hop). */
export async function realFetch(url: string, method: NetMethod, opts: TransportOptions): Promise<TransportResult> {
  const first = parseHttpsUrl(url);
  if (!first.ok) return { ok: false, code: 'blocked', reason: first.reason };
  if (!methodAllowed(opts.grants, first.origin, method)) return { ok: false, code: 'blocked', reason: `no grant for ${method} on ${originKey(first.origin)}` }; // the FIRST request needs a grant too (QA1)
  let req = { method, url };
  for (let hops = 0; ; hops++) {
    const r = await requestOnce(req.url, req.method, opts);
    if (!r.ok) return r;
    if (!r.redirect) return r;
    const plan = redirectPlan(req, r.redirect.status, r.redirect.location, opts.grants, hops);
    if (!plan.ok) return { ok: false, code: 'blocked', reason: plan.reason };
    req = plan.next;
  }
}
