// Real Wi-Fi mode, slice 2: bridge core transport (loopback listener, fixed asset manifest,
// pre-upgrade bounds, Host/Origin checks, first-message token auth, wire caps, lease).
// Plan: docs/notes/real-mode-plan-2026-11-29.md rev 3, which lives on the plan branch
// p0/wifi-real-mode-v1 (@ 587b609 at this writing) - it is not merged to develop yet.
// NO network egress here (slice 3). Nothing here enables Real mode; the radio hook still refuses 'real'.
import * as http from 'node:http';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { assertPinnedNode, realFetch, TransportResult } from './transport';
import { GrantRegistry, GrantBook, LIMITS, Origin, OriginGrant, parseHttpsUrl, originKey, NetMethod } from '../simulation/realmode/netPolicy';

const WS_HEADER_MAX = 14; // worst-case server frame header counted against the byte cap
const CONSENT_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

export const BRIDGE_LIMITS = {
  maxPreUpgrade: 8,          // simultaneous TCP connections that have not completed an upgrade
  headerTimeoutMs: 5000,     // headers must complete within this of the request's first byte; before any byte the connect clock uses the same budget
  headerMaxBytes: 8192,      // total header block
  maxUnauthed: 4,            // upgraded sockets without a completed auth
  authDeadlineMs: 5000,      // first frame must arrive within this
  maxFrameBytes: 65536,      // one WS frame payload, 64 KiB
  maxMessageBytes: 1048576,  // one reassembled WS message, 1 MiB
  maxMessagesPerSec: 120,    // per-connection message rate
  outQueueBytes: 65536,      // per-connection unsent output byte cap
  maxInflightNet: 8,         // net requests in flight per connection
  maxNetReplyBytes: 60000,   // BYTES of one whole net-result frame (envelope included); must fit the out-queue cap (v1: no chunking); bigger replies are refused, not killed
  maxOutstandingConsent: 8,  // requests awaiting consent per connection, counting duplicates
  maxPromptsPerMin: 4,       // new terminal prompts per minute, bridge-wide
  promptTimeoutMs: 120000,   // unanswered prompt is denied
  leaseRenewMs: 30000,       // renderer renews at least this often
  leaseExpiryMs: 90000,      // no renewal within this: session revoked bridge-side
  maxSessionMs: 8 * 3600 * 1000, // absolute session ceiling
} as const;
export type BridgeLimits = typeof BRIDGE_LIMITS;

export type ConsentDecision = 'allow' | 'deny';
export interface ConsentPrompter {
  /** Show one prompt in the bridge's own terminal. Must never resolve on non-TTY stdin (deny instead).
   *  The signal aborts when the bridge settles the prompt another way (timeout, bridge close): the
   *  prompter must resolve deny and stop listening for its answer (QA1: a dead prompt takes no answer). */
  ask(spec: { origin: string; method: string; runId: string; projectId: string }, signal?: AbortSignal): Promise<ConsentDecision>;
}

export type NetTransport = (url: string, method: NetMethod, o: { grants: readonly OriginGrant[]; signal: AbortSignal }) => Promise<TransportResult>;

export interface BridgeOptions {
  token: string;                    // 128-bit CSPRNG hex, printed to the terminal by the CLI wrapper
  assets: Map<string, string>;      // fixed manifest: exact path -> body; nothing else is served
  alive: string;                    // fixed alive string
  consent: ConsentPrompter;
  runId?: string;
  projectId?: string;
  boardId?: string;
  grants?: GrantRegistry; // production: one registry per bridge process; tests share one to pin triple binding
  now?: () => number;
  // Bound overrides are for tests only; production uses BRIDGE_LIMITS.
  headerTimeoutMs?: number;
  authDeadlineMs?: number;
  leaseExpiryMs?: number;
  maxSessionMs?: number;
  promptTimeoutMs?: number;
  promptWindowMs?: number;
  hiddenRevokeMs?: number;
  maxPromptsPerMin?: number;
  netTransport?: NetTransport; // production: realFetch; tests inject a controllable fake
  writableLengthOf?: (socket: net.Socket) => number; // test seam for the out-queue cap
}

export interface Bridge {
  port: number;
  close(): Promise<void>;
  revokeGrants(): void; // the terminal 'revoke' line: immediate, whole book
}
/** Test-only introspection; never part of the bridge's runtime surface. */
const droppedFramesOf = new WeakMap<Bridge, () => number>(); // per-bridge: no last-created singleton
const isAllowedOf = new WeakMap<Bridge, (origin: string, method: NetMethod) => 'ok' | 'blocked' | 'revoked'>();
const bookCountsOf = new WeakMap<Bridge, () => { live: number; revoked: number }>();
export const __bridgeTest = {
  createBridgeWithNodeVersion: (opts: BridgeOptions, nodeVersion: string) => createBridgeImpl(opts, nodeVersion),
  droppedFrames: (b: Bridge) => droppedFramesOf.get(b)?.() ?? 0,
  isAllowed: (b: Bridge, origin: string, method: NetMethod) => isAllowedOf.get(b)?.(origin, method) ?? 'blocked',
  bookCounts: (b: Bridge) => bookCountsOf.get(b)?.() ?? { live: 0, revoked: 0 },
};

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** Every 200 the bridge's HTTP side sends: no sniffing, no framing, and only same-origin loads if a page ever renders it. */
export const ASSET_SECURITY_HEADERS = { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' } as const;

interface Conn {
  socket: net.Socket;
  authed: boolean;
  chunks: Buffer[];        // unparsed inbound bytes as a list (QA2: no O(n^2) concat per dribble)
  chunksLen: number;
  fragOp: number;          // 0 = no fragmented message in progress
  frags: Buffer[];         // fragment list + running total (no quadratic re-concat)
  fragLen: number;
  frameTimes: number[];    // EVERY frame counts toward the rate limit (QA1: fragments/pings too)
  timers: Set<NodeJS.Timeout>;
  lastRenew: number;
  bornAt: number;
  dead: boolean;
  book?: GrantBook;                    // per-CONNECTION book, created at auth (QA1/QA2: no cross-session latch)
  hiddenTimer?: NodeJS.Timeout | null; // renderer-asserted hidden countdown (advisory)
  inflight?: Map<number, AbortController>; // net requests in flight; aborted with the session or a revoke
}

/** Production entry: always checks the running process.version. The version override lives only in __bridgeTest. */
export function createBridge(opts: BridgeOptions): Promise<Bridge> { return createBridgeImpl(opts, undefined); }

async function createBridgeImpl(opts: BridgeOptions, nodeVersion: string | undefined): Promise<Bridge> {
  assertPinnedNode(nodeVersion); // startup refusal: an unpinned runtime never binds a socket
  const now = opts.now ?? (() => Date.now());
  const headerTimeoutMs = opts.headerTimeoutMs ?? BRIDGE_LIMITS.headerTimeoutMs;
  const authDeadlineMs = opts.authDeadlineMs ?? BRIDGE_LIMITS.authDeadlineMs;
  const leaseExpiryMs = opts.leaseExpiryMs ?? BRIDGE_LIMITS.leaseExpiryMs;
  const maxSessionMs = opts.maxSessionMs ?? BRIDGE_LIMITS.maxSessionMs;
  const promptTimeoutMs = opts.promptTimeoutMs ?? BRIDGE_LIMITS.promptTimeoutMs;
  const promptWindowMs = opts.promptWindowMs ?? 60000;
  const hiddenRevokeMs = opts.hiddenRevokeMs ?? LIMITS.hiddenRevokeMs;
  const maxPromptsPerMin = opts.maxPromptsPerMin ?? BRIDGE_LIMITS.maxPromptsPerMin;
  const runId = opts.runId ?? 'run';
  const projectId = opts.projectId ?? 'project';
  const boardId = opts.boardId ?? 'board';
  // Grant binding (plan rev 3 slice 4): the registry validates the (project, board, run) triple once here.
  // The BOOK itself is per CONNECTION (QA1/QA2): a fresh live book is created at each auth, and the dead
  // connection's book is revoked with it - a revocation can never poison a later session.
  (opts.grants ?? new GrantRegistry()).book({ projectId, boardId, runId });
  let liveBooks = 0;    // counters, not a retained Set: a long-lived bridge keeps no dead books (v2)
  let revokedBooks = 0;

  const netTransport: NetTransport = opts.netTransport ?? ((u, m, o) => realFetch(u, m, { grants: o.grants, signal: o.signal }));

  const preUpgrade = new Set<net.Socket>();
  const conns = new Set<Conn>();
  let authedConn: Conn | null = null; // one-connection binding: at most one live authed socket

  const server = http.createServer({ maxHeaderSize: BRIDGE_LIMITS.headerMaxBytes });

  // Pre-upgrade accounting (QA1): a socket counts against the cap from connect until it upgrades or
  // closes - completing a request does NOT release it. The header/idle timer re-arms after every
  // response, so a keep-alive socket that goes quiet is reaped too.
  type PreState = { timer: NodeJS.Timeout; reading: boolean }; // reading: a request's headers are in progress
  const preState = new WeakMap<net.Socket, PreState>();
  // The clock arms only when NO request is in progress (connect, first byte, response finish) - a
  // dripped byte mid-headers must NOT restart it, or a 1-byte-per-half-timeout trickle lives forever.
  const armPre = (socket: net.Socket) => {
    const st = preState.get(socket);
    if (!st || st.reading) return;
    st.reading = true;
    clearTimeout(st.timer);
    st.timer = setTimeout(() => socket.destroy(), headerTimeoutMs);
  };
  server.on('connection', (socket) => {
    if (preUpgrade.size >= BRIDGE_LIMITS.maxPreUpgrade) { socket.destroy(); return; }
    preUpgrade.add(socket);
    preState.set(socket, { timer: setTimeout(() => socket.destroy(), headerTimeoutMs), reading: false }); // connect clock: idle, waiting for the first byte
    // prependListener: the arm must run BEFORE Node's parser emits 'request' (which clears it),
    // otherwise the byte-arm lands after the clear and becomes a stray idle clock.
    socket.prependListener('data', () => armPre(socket)); // first byte of a request starts its ONE clock
    socket.on('close', () => releasePre(socket));
  });
  const releasePre = (socket: net.Socket) => {
    const st = preState.get(socket);
    if (st) clearTimeout(st.timer);
    preState.delete(socket);
    preUpgrade.delete(socket);
  };
  const headersDone = (socket: net.Socket) => { // this request's headers are complete: stop its clock
    const st = preState.get(socket);
    if (st) { clearTimeout(st.timer); st.reading = false; }
  };
  const responseDone = (socket: net.Socket) => armPre(socket); // idle keep-alive: the next request's clock runs

  server.on('clientError', (_err, socket) => {
    releasePre(socket as net.Socket);
    try { socket.end('HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\n\r\n'); } catch { /* already gone */ }
  });

  server.on('request', (req, res) => {
    headersDone(req.socket as net.Socket);
    res.on('finish', () => responseDone(req.socket as net.Socket));
    const boundPort = (server.address() as net.AddressInfo).port;
    if (req.headers.host !== `127.0.0.1:${boundPort}`) { res.writeHead(403).end('forbidden'); return; } // DNS-rebinding: Host pinned on plain requests too
    if (req.method !== 'GET') { res.writeHead(405).end('method not allowed'); return; }
    const path = (req.url ?? '').split(/[?#]/)[0]; // exact manifest keys; no decoding, no filesystem join
    if (path === '/alive') { res.writeHead(200, { 'content-type': 'text/plain', ...ASSET_SECURITY_HEADERS }).end(opts.alive); return; }
    const body = opts.assets.get(path);
    if (body === undefined) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': 'application/octet-stream', ...ASSET_SECURITY_HEADERS }).end(body);
  });

  const refuse = (socket: net.Socket, status: number, text: string) => {
    try {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n\r\n`, () => socket.destroy());
      setTimeout(() => socket.destroy(), 500).unref(); // safety: a half-open peer cannot keep it alive
    } catch { /* gone */ }
  };

  server.on('upgrade', (req, rawSocket, head) => {
    const socket = rawSocket as net.Socket;
    releasePre(socket); // upgraded sockets leave the pre-upgrade accounting
    const port = (server.address() as net.AddressInfo).port;
    if (head && head.length > 0) { refuse(socket, 400, 'Bad Request'); return; }
    if (req.headers.host !== `127.0.0.1:${port}`) { refuse(socket, 403, 'Forbidden'); return; }
    // A real WebSocket handshake names both: Upgrade: websocket and a Connection list containing "upgrade".
    if (String(req.headers.upgrade ?? '').trim().toLowerCase() !== 'websocket') { refuse(socket, 400, 'Bad Request'); return; }
    if (!String(req.headers.connection ?? '').toLowerCase().split(',').some((t) => t.trim() === 'upgrade')) { refuse(socket, 400, 'Bad Request'); return; }
    if (req.headers.origin !== `http://127.0.0.1:${port}`) { refuse(socket, 403, 'Forbidden'); return; }
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string' || key.length === 0 || key.length > 128) { refuse(socket, 400, 'Bad Request'); return; }
    if (req.headers['sec-websocket-version'] !== '13') { refuse(socket, 400, 'Bad Request'); return; }
    const unauthed = [...conns].filter((c) => !c.authed && !c.dead).length;
    if (unauthed >= BRIDGE_LIMITS.maxUnauthed) { refuse(socket, 429, 'Too Many Requests'); return; }
    // No Sec-WebSocket-Extensions in the response: permessage-deflate is never negotiated (plan rev 3).
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    // Origin was enforced at upgrade (only the served origin ever reaches this point); that IS the
    // token-to-origin binding of plan section 4, so it is not stored again per connection.
    const conn: Conn = {
      socket, authed: false, chunks: [], chunksLen: 0,
      fragOp: 0, frags: [], fragLen: 0, frameTimes: [], timers: new Set(),
      lastRenew: now(), bornAt: now(), dead: false,
    };
    conns.add(conn);
    conn.timers.add(setTimeout(() => { if (!conn.authed) kill(conn); }, authDeadlineMs));
    socket.on('data', (d) => onData(conn, d));
    // HTTP-upgraded sockets are half-open: a client FIN delivers 'end' and NEVER 'close' (probed on the
    // pinned Node) - without this a graceful renderer disconnect would keep grants alive indefinitely.
    socket.on('end', () => kill(conn));
    socket.on('close', () => cleanup(conn));
    socket.on('error', () => cleanup(conn));
  });

  function kill(conn: Conn) { try { conn.socket.destroy(); } catch { /* gone */ } cleanup(conn); }

  // ---- consent prompt queue (plan rev 3 section 3: caps, dedupe, rate limit, timeout-deny) ----
  interface PendingPrompt {
    key: string; canonical: string; method: string;
    waiters: Array<{ conn: Conn; id: number }>;
    timer: NodeJS.Timeout;
    abort: AbortController;          // cancels the terminal prompt when the bridge settles it (QA1)
    grantOrigin: Origin;             // validated origin + method set, written only in the live settle path
    grantMethods: ReadonlySet<NetMethod>;
  }
  const prompts = new Map<string, PendingPrompt>();
  const promptTimes: number[] = []; // bridge-wide new-prompt rate window

  const replyConsent = (conn: Conn, id: number, decision: string) =>
    sendFrame(conn, 1, Buffer.from(JSON.stringify({ type: 'consent-result', id, decision })));

  // Settle by PROMPT OBJECT, never by key (QA1): a late answer to a dead prompt settles nothing.
  function settlePrompt(p: PendingPrompt, decision: 'allow' | 'deny') {
    if (prompts.get(p.key) !== p) return; // a late answer settles and grants NOTHING (QA2)
    prompts.delete(p.key);
    clearTimeout(p.timer);
    p.abort.abort(); // the terminal's pending prompt is cancelled with the settlement (QA1)
    for (const w of p.waiters) {
      if (w.conn.dead) continue;
      let d = decision;
      if (d === 'allow') {
        try { w.conn.book?.grant(p.grantOrigin, p.grantMethods); }
        catch { d = 'deny'; } // a refused grant write (revoked book, origin cap) fails closed (QA1)
      }
      replyConsent(w.conn, w.id, d);
    }
  }

  function onConsentRequest(conn: Conn, id: unknown, origin: unknown, method: unknown) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || typeof origin !== 'string' || typeof method !== 'string') return;
    // Validate BEFORE anything reaches the terminal (QA1): the origin must re-parse through the strict
    // engine parser to a bare canonical origin (no path, no userinfo, https only, no control chars);
    // the method must come from the fixed enum. Only the canonical form is ever printed.
    const parsed = parseHttpsUrl(origin);
    if (!parsed.ok || parsed.path !== '/' || !CONSENT_METHODS.has(method)) {
      if (typeof id === 'number') replyConsent(conn, id, 'blocked');
      return;
    }
    const canonical = originKey(parsed.origin); // e.g. https://a.example.com:443
    // Outstanding cap per connection, COUNTING DUPLICATES: every waiter this connection holds.
    let outstanding = 0;
    for (const p of prompts.values()) for (const w of p.waiters) if (w.conn === conn) outstanding++;
    if (outstanding >= BRIDGE_LIMITS.maxOutstandingConsent) { replyConsent(conn, id, 'blocked'); return; }
    const key = JSON.stringify([canonical, method]); // no delimiter collision is possible
    const existing = prompts.get(key);
    if (existing) { existing.waiters.push({ conn, id }); return; } // dedupe onto the open prompt
    const t = now();
    while (promptTimes.length > 0 && t - promptTimes[0] > promptWindowMs) promptTimes.shift();
    if (promptTimes.length >= maxPromptsPerMin) { replyConsent(conn, id, 'blocked'); return; }
    promptTimes.push(t);
    const abort = new AbortController();
    // GET-only default: a GET consent covers the safe reads {GET, HEAD}; a mutate consent grants exactly
    // the asked method - a POST line never implies reads (plan rev 3 slice 4). Written only in settlePrompt's
    // live path, per waiter connection, after the prompts.get(p.key) === p check (QA1/QA2).
    const grantMethods: ReadonlySet<NetMethod> = method === 'GET' ? new Set<NetMethod>(['GET', 'HEAD']) : new Set<NetMethod>([method as NetMethod]);
    const p: PendingPrompt = { key, canonical, method, waiters: [{ conn, id }], timer: setTimeout(() => settlePrompt(p, 'deny'), promptTimeoutMs), abort, grantOrigin: parsed.origin, grantMethods }; // default-deny on timeout
    prompts.set(key, p);
    Promise.resolve(opts.consent.ask({ origin: canonical, method, runId, projectId }, abort.signal))
      .then((d) => settlePrompt(p, d === 'allow' ? 'allow' : 'deny')) // exactly 'allow' allows; anything else denies (QA1)
      .catch(() => settlePrompt(p, 'deny'));
  }

  // ---- net broker (slice 5): grant check on EVERY request, abortable, capped, late results dropped ----
  const replyNet = (conn: Conn, id: number, r: Record<string, unknown>) =>
    sendFrame(conn, 1, Buffer.from(JSON.stringify({ type: 'net-result', id, ...r, tRealMs: now() })));
  const netBlocked = (conn: Conn, id: number, reason: string) => replyNet(conn, id, { ok: false, code: 'blocked', reason });

  function onNetRequest(conn: Conn, msg: { id?: unknown; url?: unknown; method?: unknown; body?: unknown; headers?: unknown }) {
    const { id, url, method } = msg;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || typeof url !== 'string' || typeof method !== 'string') return; // malformed: ignored
    const book = conn.book;
    if (!book) return;
    const inflight = (conn.inflight ??= new Map());
    // v1 carries neither bodies nor headers (the transport has none): refuse loudly, never drop silently.
    if (msg.body !== undefined || msg.headers !== undefined) { netBlocked(conn, id, 'request bodies and headers are not supported'); return; }
    if (!CONSENT_METHODS.has(method)) { netBlocked(conn, id, 'method not allowed'); return; }
    const parsed = parseHttpsUrl(url);
    if (!parsed.ok) { netBlocked(conn, id, 'url refused'); return; }
    const verdict = book.isAllowed(parsed.origin, method as NetMethod, now());
    if (verdict === 'revoked') { replyNet(conn, id, { ok: false, code: 'revoked', reason: 'grants revoked' }); return; }
    if (verdict !== 'ok') { netBlocked(conn, id, 'no grant for this origin and method'); return; }
    if (inflight.has(id) || inflight.size >= BRIDGE_LIMITS.maxInflightNet) { netBlocked(conn, id, 'too many requests in flight'); return; }
    const ac = new AbortController();
    inflight.set(id, ac);
    const finish = (r: TransportResult) => {
      // Late-delivery suppression: an aborted, revoked or disconnected request is never answered.
      if (conn.dead || ac.signal.aborted || inflight.get(id) !== ac) return;
      inflight.delete(id);
      if (!r.ok) { replyNet(conn, id, { ok: false, code: r.code === 'aborted' ? 'revoked' : r.code, reason: r.reason }); return; }
      const payload = { ok: true, status: r.status, headers: r.headers, bodyB64: r.body.toString('base64') };
      // BYTES of the whole encoded frame (envelope included), not characters: the out-queue cap counts bytes and a
      // non-ASCII header is 2-3 bytes per character. An oversize reply is refused here; it must never reach sendFrame's kill.
      const frame = JSON.stringify({ type: 'net-result', id, ...payload, tRealMs: now() });
      if (Buffer.byteLength(frame) + WS_HEADER_MAX > BRIDGE_LIMITS.maxNetReplyBytes) { netBlocked(conn, id, 'response too large for the bridge channel'); return; }
      sendFrame(conn, 1, Buffer.from(frame));
    };
    Promise.resolve()
      .then(() => netTransport(url, method as NetMethod, { grants: book.snapshot(now()), signal: ac.signal }))
      .then(finish, () => finish({ ok: false, code: 'no-network', reason: 'transport failed' }));
  }

  /** Abort every in-flight net request of a connection. reply=true tells the renderer (revoke); a dead connection gets nothing. */
  function abortInflight(conn: Conn | null | undefined, reply: boolean) {
    if (!conn?.inflight) return;
    const entries = [...conn.inflight];
    conn.inflight.clear();
    for (const [id, ac] of entries) { ac.abort(); if (reply && !conn.dead) replyNet(conn, id, { ok: false, code: 'revoked', reason: 'grants revoked' }); }
  }

  function cleanup(conn: Conn) {
    if (conn.dead) return;
    conn.dead = true;
    abortInflight(conn, false); // session gone: cancel every in-flight request, answer nothing
    for (const t of conn.timers) clearTimeout(t);
    conn.timers.clear();
    for (const p of prompts.values()) p.waiters = p.waiters.filter((w) => w.conn !== conn);
    conn.chunks = [];
    conn.chunksLen = 0;
    conn.frags = [];
    conn.fragLen = 0;
    conn.frameTimes = [];
    conns.delete(conn);
    if (conn.book) { // the session is the grant's lifetime; the dead connection's book stays revoked forever
      conn.book.revokeAll();
      liveBooks--;
      revokedBooks++;
    }
    if (authedConn === conn) authedConn = null;
  }

  const writableLengthOf = opts.writableLengthOf ?? ((socket: net.Socket) => socket.writableLength);
  let droppedTotal = 0; // bridge-level: survives the killed connection's cleanup
  function sendFrame(conn: Conn, op: number, payload: Buffer) {
    if (conn.dead || conn.socket.destroyed) return;
    // Out-queue cap (plan rev 3): the frame about to be written counts against the cap; overflow
    // refuses and KILLS the connection - a silently dropped reply would leave the renderer waiting
    // forever, a clean disconnect surfaces as an ordinary session error.
    if (writableLengthOf(conn.socket) + payload.length > BRIDGE_LIMITS.outQueueBytes) { droppedTotal++; kill(conn); return; }
    let header: Buffer;
    if (payload.length < 126) header = Buffer.from([0x80 | op, payload.length]);
    else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | op; header[1] = 126; header.writeUInt16BE(payload.length, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | op; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
    try { conn.socket.write(Buffer.concat([header, payload])); } catch { cleanup(conn); }
  }

  const tokenBuf = Buffer.from(String(opts.token), 'utf8');
  const tokenEq = (candidate: unknown) =>
    typeof candidate === 'string' &&
    (() => { const b = Buffer.from(candidate, 'utf8'); return b.length === tokenBuf.length && crypto.timingSafeEqual(b, tokenBuf); })();
  function onMessage(conn: Conn, text: string) {
    if (!conn.authed) {
      let msg: { type?: unknown; token?: unknown };
      try { msg = JSON.parse(text); } catch { kill(conn); return; }
      if (msg.type !== 'auth' || !tokenEq(msg.token)) { kill(conn); return; } // constant-time compare
      if (authedConn && !authedConn.dead) { kill(conn); return; } // one live connection per token
      conn.authed = true;
      authedConn = conn;
      conn.book = new GrantBook(); // fresh live book per authenticated connection (QA1/QA2)
      liveBooks++;
      // Lease: no renewal within leaseExpiryMs revokes the session bridge-side; maxSessionMs is absolute.
      const lease = setInterval(() => { if (now() - conn.lastRenew > leaseExpiryMs) { clearInterval(lease); kill(conn); } }, Math.min(leaseExpiryMs, 1000));
      conn.timers.add(lease as unknown as NodeJS.Timeout);
      conn.timers.add(setTimeout(() => kill(conn), maxSessionMs));
      sendFrame(conn, 1, Buffer.from(JSON.stringify({ type: 'authed' })));
      return;
    }
    let msg: { type?: unknown; id?: unknown; origin?: unknown; method?: unknown; url?: unknown; body?: unknown; headers?: unknown };
    try { msg = JSON.parse(text); } catch { return; } // malformed post-auth frame: ignore, never crash
    if (msg.type === 'renew') conn.lastRenew = now();
    else if (msg.type === 'consent') onConsentRequest(conn, msg.id, msg.origin, msg.method);
    else if (msg.type === 'net') onNetRequest(conn, msg);
    else if (msg.type === 'hidden') {
      // Renderer-ASSERTED (advisory against an honest idle renderer only): hide too long and the
      // connection dies, taking its book with it. 'visible' disarms.
      if (!conn.hiddenTimer) { // idempotent: the FIRST hidden frame starts the clock; repeats never defer the kill (v2)
        conn.hiddenTimer = setTimeout(() => kill(conn), hiddenRevokeMs);
        conn.timers.add(conn.hiddenTimer);
      }
    } else if (msg.type === 'visible') {
      if (conn.hiddenTimer) { clearTimeout(conn.hiddenTimer); conn.timers.delete(conn.hiddenTimer); conn.hiddenTimer = null; }
    }
    // No 'grant' branch: a renderer frame can NEVER create a grant - only the terminal prompt can.
  }

  function onData(conn: Conn, d: Buffer) {
    if (conn.dead) return;
    conn.chunks.push(d);          // list + total; concat only what we parse (QA2: dribble-safe)
    conn.chunksLen += d.length;
    let buf: Buffer | null = null;
    const peek = () => {
      if (buf === null) { buf = conn.chunks.length === 1 ? conn.chunks[0] : Buffer.concat(conn.chunks, conn.chunksLen); }
      return buf;
    };
    const consume = (n: number) => {
      conn.chunksLen -= n;
      let left = n;
      while (left > 0 && conn.chunks.length > 0) {
        const head = conn.chunks[0];
        if (head.length <= left) { conn.chunks.shift(); left -= head.length; }
        else { conn.chunks[0] = head.subarray(left); left = 0; }
      }
      buf = null;
    };
    for (;;) {
      if (conn.chunksLen < 2) return;
      const head0 = peek();
      const b0 = head0[0];
      const b1 = head0[1];
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const op = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (rsv !== 0) { kill(conn); return; }        // extensions were never negotiated: RSV must be 0
      if (!masked) { kill(conn); return; }           // client frames are always masked
      if (len === 126) { if (conn.chunksLen < 4) return; len = peek().readUInt16BE(2); off = 4; }
      else if (len === 127) { if (conn.chunksLen < 10) return; const big = peek().readBigUInt64BE(2); if (big > BigInt(BRIDGE_LIMITS.maxMessageBytes)) { kill(conn); return; } len = Number(big); off = 10; }
      if (len > BRIDGE_LIMITS.maxFrameBytes) { kill(conn); return; }
      const isControl = op >= 8;
      if (isControl && (!fin || len > 125)) { kill(conn); return; }
      if (conn.chunksLen < off + 4 + len) return;
      const whole = peek();
      const mask = whole.subarray(off, off + 4);
      const payload = Buffer.from(whole.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      consume(off + 4 + len);
      // Rate accounting: EVERY frame counts (QA1) - messages, fragments, pings, pongs, closes.
      const ft = now();
      conn.frameTimes = conn.frameTimes.filter((x) => ft - x < 1000);
      if (conn.frameTimes.length >= BRIDGE_LIMITS.maxMessagesPerSec) { kill(conn); return; }
      conn.frameTimes.push(ft);
      if (op === 8) { sendFrame(conn, 8, payload.subarray(0, 125)); kill(conn); return; } // echo the close, then die
      if (op === 9) { if (conn.authed) sendFrame(conn, 10, payload); continue; } // unauth pings: ignored, still counted
      if (op === 10) continue;                                  // pong
      if (op !== 1 && op !== 0) { kill(conn); return; }         // binary/unknown: not in v1
      if (op === 1 && conn.fragOp !== 0) { kill(conn); return; } // new message while fragmented
      if (op === 0 && conn.fragOp === 0) { kill(conn); return; } // continuation without start
      if (op === 1) conn.fragOp = 1;
      conn.frags.push(payload);                                 // list + total: no quadratic re-concat
      conn.fragLen += payload.length;
      if (conn.fragLen > BRIDGE_LIMITS.maxMessageBytes) { kill(conn); return; }
      if (!fin) continue;
      const whole2 = Buffer.concat(conn.frags, conn.fragLen);
      let utf8ok = true;
      try { new TextDecoder('utf-8', { fatal: true }).decode(whole2); } catch { utf8ok = false; }
      if (!utf8ok) { kill(conn); return; } // 1007: text frames carry valid UTF-8 or die
      const text = whole2.toString('utf8');
      conn.fragOp = 0;
      conn.frags = [];
      conn.fragLen = 0;
      onMessage(conn, text);
      if (conn.dead) return;
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve()); // loopback only, ephemeral exact port
  });

  const bridge: Bridge = {
    port: (server.address() as net.AddressInfo).port,
    revokeGrants: () => { authedConn?.book?.revokeAll(); abortInflight(authedConn, true); }, // the terminal 'revoke' line: immediate; in-flight requests are aborted and told
    close: () => new Promise<void>((resolve) => {
      for (const p of [...prompts.values()]) settlePrompt(p, 'deny'); // no prompt outlives the bridge (QA2)
      for (const c of [...conns]) kill(c);
      for (const s of [...preUpgrade]) s.destroy();
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
  droppedFramesOf.set(bridge, () => droppedTotal);
  isAllowedOf.set(bridge, (origin, method) => {
    const p = parseHttpsUrl(origin);
    if (!p.ok || !authedConn?.book) return 'blocked'; // no live session, nothing to consult
    return authedConn.book.isAllowed(p.origin, method, now());
  });
  bookCountsOf.set(bridge, () => ({ live: liveBooks, revoked: revokedBooks }));
  return bridge;
}
