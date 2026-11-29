// Real Wi-Fi mode, slice 2: bridge core transport (loopback listener, fixed asset manifest,
// pre-upgrade bounds, Host/Origin checks, first-message token auth, wire caps, lease).
// Plan docs/notes/real-mode-plan-2026-11-29.md rev 3 sections 1/4. NO network egress here (slice 3).
// Nothing in this file enables Real mode for firmware; the radio hook still refuses 'real'.
import * as http from 'node:http';
import * as net from 'node:net';
import * as crypto from 'node:crypto';

export const BRIDGE_LIMITS = {
  maxPreUpgrade: 8,          // simultaneous TCP connections that have not completed an upgrade
  headerTimeoutMs: 5000,     // headers must complete within this or the socket is destroyed
  headerMaxBytes: 8192,      // total header block
  maxUnauthed: 4,            // upgraded sockets without a completed auth
  authDeadlineMs: 5000,      // first frame must arrive within this
  maxFrameBytes: 65536,      // one WS frame payload, 64 KiB
  maxMessageBytes: 1048576,  // one reassembled WS message, 1 MiB
  maxMessagesPerSec: 120,    // per-connection message rate
  outQueueBytes: 65536,      // per-connection unsent output byte cap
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
  /** Show one prompt in the bridge's own terminal. Must never resolve on non-TTY stdin (deny instead). */
  ask(spec: { origin: string; method: string; runId: string; projectId: string }): Promise<ConsentDecision>;
}

export interface BridgeOptions {
  token: string;                    // 128-bit CSPRNG hex, printed to the terminal by the CLI wrapper
  assets: Map<string, string>;      // fixed manifest: exact path -> body; nothing else is served
  alive: string;                    // fixed alive string
  consent: ConsentPrompter;
  runId?: string;
  projectId?: string;
  now?: () => number;
  // Bound overrides are for tests only; production uses BRIDGE_LIMITS.
  headerTimeoutMs?: number;
  authDeadlineMs?: number;
  leaseExpiryMs?: number;
  maxSessionMs?: number;
  promptTimeoutMs?: number;
  promptWindowMs?: number;
  maxPromptsPerMin?: number;
}

export interface Bridge {
  port: number;
  close(): Promise<void>;
}

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

interface Conn {
  socket: net.Socket;
  authed: boolean;
  origin: string;
  buf: Buffer;
  fragOp: number;          // 0 = no fragmented message in progress
  fragData: Buffer;
  msgTimes: number[];
  timers: Set<NodeJS.Timeout>;
  lastRenew: number;
  bornAt: number;
  dead: boolean;
}

export async function createBridge(opts: BridgeOptions): Promise<Bridge> {
  const now = opts.now ?? (() => Date.now());
  const headerTimeoutMs = opts.headerTimeoutMs ?? BRIDGE_LIMITS.headerTimeoutMs;
  const authDeadlineMs = opts.authDeadlineMs ?? BRIDGE_LIMITS.authDeadlineMs;
  const leaseExpiryMs = opts.leaseExpiryMs ?? BRIDGE_LIMITS.leaseExpiryMs;
  const maxSessionMs = opts.maxSessionMs ?? BRIDGE_LIMITS.maxSessionMs;
  const promptTimeoutMs = opts.promptTimeoutMs ?? BRIDGE_LIMITS.promptTimeoutMs;
  const promptWindowMs = opts.promptWindowMs ?? 60000;
  const maxPromptsPerMin = opts.maxPromptsPerMin ?? BRIDGE_LIMITS.maxPromptsPerMin;
  const runId = opts.runId ?? 'run';
  const projectId = opts.projectId ?? 'project';

  const preUpgrade = new Set<net.Socket>();
  const conns = new Set<Conn>();
  let authedConn: Conn | null = null; // one-connection binding: at most one live authed socket

  const server = http.createServer({ maxHeaderSize: BRIDGE_LIMITS.headerMaxBytes });

  server.on('connection', (socket) => {
    if (preUpgrade.size >= BRIDGE_LIMITS.maxPreUpgrade) { socket.destroy(); return; }
    preUpgrade.add(socket);
    const timer = setTimeout(() => socket.destroy(), headerTimeoutMs);
    const done = () => { clearTimeout(timer); preUpgrade.delete(socket); };
    socket.on('close', done);
    (socket as unknown as { __bridgeHeadersDone?: () => void }).__bridgeHeadersDone = done;
  });

  const headersDone = (socket: net.Socket) => {
    const fn = (socket as unknown as { __bridgeHeadersDone?: () => void }).__bridgeHeadersDone;
    if (fn) { fn(); delete (socket as unknown as { __bridgeHeadersDone?: () => void }).__bridgeHeadersDone; }
  };

  server.on('clientError', (_err, socket) => {
    headersDone(socket as net.Socket);
    try { socket.end('HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\n\r\n'); } catch { /* already gone */ }
  });

  server.on('request', (req, res) => {
    headersDone(req.socket as net.Socket);
    if (req.method !== 'GET') { res.writeHead(405).end('method not allowed'); return; }
    const path = (req.url ?? '').split(/[?#]/)[0]; // exact manifest keys; no decoding, no filesystem join
    if (path === '/alive') { res.writeHead(200, { 'content-type': 'text/plain' }).end(opts.alive); return; }
    const body = opts.assets.get(path);
    if (body === undefined) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(body);
  });

  const refuse = (socket: net.Socket, status: number, text: string) => {
    try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n\r\n`); } catch { /* gone */ }
  };

  server.on('upgrade', (req, rawSocket, head) => {
    const socket = rawSocket as net.Socket;
    headersDone(socket);
    const port = (server.address() as net.AddressInfo).port;
    if (head && head.length > 0) { refuse(socket, 400, 'Bad Request'); return; }
    if (req.headers.host !== `127.0.0.1:${port}`) { refuse(socket, 403, 'Forbidden'); return; }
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
    const conn: Conn = {
      socket, authed: false, origin: req.headers.origin, buf: Buffer.alloc(0),
      fragOp: 0, fragData: Buffer.alloc(0), msgTimes: [], timers: new Set(),
      lastRenew: now(), bornAt: now(), dead: false,
    };
    conns.add(conn);
    conn.timers.add(setTimeout(() => { if (!conn.authed) kill(conn); }, authDeadlineMs));
    socket.on('data', (d) => onData(conn, d));
    socket.on('close', () => cleanup(conn));
    socket.on('error', () => cleanup(conn));
  });

  function kill(conn: Conn) { try { conn.socket.destroy(); } catch { /* gone */ } cleanup(conn); }

  // ---- consent prompt queue (plan rev 3 section 3: caps, dedupe, rate limit, timeout-deny) ----
  interface PendingPrompt { key: string; waiters: Array<{ conn: Conn; id: number }>; timer: NodeJS.Timeout }
  const prompts = new Map<string, PendingPrompt>();
  const promptTimes: number[] = []; // bridge-wide new-prompt rate window

  const replyConsent = (conn: Conn, id: number, decision: string) =>
    sendFrame(conn, 1, Buffer.from(JSON.stringify({ type: 'consent-result', id, decision })));

  function settlePrompt(key: string, decision: 'allow' | 'deny') {
    const p = prompts.get(key);
    if (!p) return;
    prompts.delete(key);
    clearTimeout(p.timer);
    for (const w of p.waiters) if (!w.conn.dead) replyConsent(w.conn, w.id, decision);
  }

  function onConsentRequest(conn: Conn, id: unknown, origin: unknown, method: unknown) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || typeof origin !== 'string' || typeof method !== 'string') return;
    // Outstanding cap per connection, COUNTING DUPLICATES: every waiter this connection holds.
    let outstanding = 0;
    for (const p of prompts.values()) for (const w of p.waiters) if (w.conn === conn) outstanding++;
    if (outstanding >= BRIDGE_LIMITS.maxOutstandingConsent) { replyConsent(conn, id, 'blocked'); return; }
    const key = `${origin}|${method}`;
    const existing = prompts.get(key);
    if (existing) { existing.waiters.push({ conn, id }); return; } // dedupe onto the open prompt
    const t = now();
    while (promptTimes.length > 0 && t - promptTimes[0] > promptWindowMs) promptTimes.shift();
    if (promptTimes.length >= maxPromptsPerMin) { replyConsent(conn, id, 'blocked'); return; }
    promptTimes.push(t);
    const timer = setTimeout(() => settlePrompt(key, 'deny'), promptTimeoutMs); // default-deny on timeout
    prompts.set(key, { key, waiters: [{ conn, id }], timer });
    Promise.resolve(opts.consent.ask({ origin, method, runId, projectId }))
      .then((d) => settlePrompt(key, d === 'allow' ? 'allow' : 'deny'))
      .catch(() => settlePrompt(key, 'deny'));
  }

  function cleanup(conn: Conn) {
    if (conn.dead) return;
    conn.dead = true;
    for (const t of conn.timers) clearTimeout(t);
    conn.timers.clear();
    for (const p of prompts.values()) p.waiters = p.waiters.filter((w) => w.conn !== conn);
    conn.buf = Buffer.alloc(0);
    conn.fragData = Buffer.alloc(0);
    conn.msgTimes = [];
    conns.delete(conn);
    if (authedConn === conn) authedConn = null;
  }

  function sendFrame(conn: Conn, op: number, payload: Buffer) {
    if (conn.dead || conn.socket.destroyed) return;
    let header: Buffer;
    if (payload.length < 126) header = Buffer.from([0x80 | op, payload.length]);
    else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | op; header[1] = 126; header.writeUInt16BE(payload.length, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | op; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
    try { conn.socket.write(Buffer.concat([header, payload])); } catch { cleanup(conn); }
  }

  function onMessage(conn: Conn, text: string) {
    const t = now();
    conn.msgTimes = conn.msgTimes.filter((x) => t - x < 1000);
    if (conn.msgTimes.length >= BRIDGE_LIMITS.maxMessagesPerSec) { kill(conn); return; }
    conn.msgTimes.push(t);
    if (!conn.authed) {
      let msg: { type?: unknown; token?: unknown };
      try { msg = JSON.parse(text); } catch { kill(conn); return; }
      if (msg.type !== 'auth' || msg.token !== opts.token) { kill(conn); return; }
      if (authedConn && !authedConn.dead) { kill(conn); return; } // one live connection per token
      conn.authed = true;
      authedConn = conn;
      // Lease: no renewal within leaseExpiryMs revokes the session bridge-side; maxSessionMs is absolute.
      const lease = setInterval(() => { if (now() - conn.lastRenew > leaseExpiryMs) { clearInterval(lease); kill(conn); } }, Math.min(leaseExpiryMs, 1000));
      conn.timers.add(lease as unknown as NodeJS.Timeout);
      conn.timers.add(setTimeout(() => kill(conn), maxSessionMs));
      sendFrame(conn, 1, Buffer.from(JSON.stringify({ type: 'authed' })));
      return;
    }
    let msg: { type?: unknown; id?: unknown; origin?: unknown; method?: unknown };
    try { msg = JSON.parse(text); } catch { return; } // malformed post-auth frame: ignore, never crash
    if (msg.type === 'renew') conn.lastRenew = now();
    else if (msg.type === 'consent') onConsentRequest(conn, msg.id, msg.origin, msg.method);
  }

  function onData(conn: Conn, d: Buffer) {
    if (conn.dead) return;
    conn.buf = Buffer.concat([conn.buf, d]);
    for (;;) {
      if (conn.buf.length < 2) return;
      const b0 = conn.buf[0];
      const b1 = conn.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const op = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (rsv !== 0) { kill(conn); return; }        // extensions were never negotiated: RSV must be 0
      if (!masked) { kill(conn); return; }           // client frames are always masked
      if (len === 126) { if (conn.buf.length < 4) return; len = conn.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (conn.buf.length < 10) return; const big = conn.buf.readBigUInt64BE(2); if (big > BigInt(BRIDGE_LIMITS.maxMessageBytes)) { kill(conn); return; } len = Number(big); off = 10; }
      if (len > BRIDGE_LIMITS.maxFrameBytes) { kill(conn); return; }
      const isControl = op >= 8;
      if (isControl && (!fin || len > 125)) { kill(conn); return; }
      if (conn.buf.length < off + 4 + len) return;
      const mask = conn.buf.subarray(off, off + 4);
      const payload = Buffer.from(conn.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      conn.buf = conn.buf.subarray(off + 4 + len);
      if (op === 8) { kill(conn); return; }                    // close
      if (op === 9) { sendFrame(conn, 10, payload); continue; } // ping -> pong
      if (op === 10) continue;                                  // pong
      if (op !== 1 && op !== 0) { kill(conn); return; }         // binary/unknown: not in v1
      if (op === 1 && conn.fragOp !== 0) { kill(conn); return; } // new message while fragmented
      if (op === 0 && conn.fragOp === 0) { kill(conn); return; } // continuation without start
      if (op === 1) conn.fragOp = 1;
      conn.fragData = Buffer.concat([conn.fragData, payload]);
      if (conn.fragData.length > BRIDGE_LIMITS.maxMessageBytes) { kill(conn); return; }
      if (!fin) continue;
      const text = conn.fragData.toString('utf8');
      conn.fragOp = 0;
      conn.fragData = Buffer.alloc(0);
      onMessage(conn, text);
      if (conn.dead) return;
    }
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve()); // loopback only, ephemeral exact port
  });

  return {
    port: (server.address() as net.AddressInfo).port,
    close: () => new Promise<void>((resolve) => {
      for (const c of [...conns]) kill(c);
      for (const s of [...preUpgrade]) s.destroy();
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
}
