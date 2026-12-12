// @vitest-environment node
// Real Wi-Fi mode, slice 2 hardening: QA1 CHANGES on f6538f1 (all reproduced on real sockets).
// 1) settlePrompt by prompt identity  2) JSON dedupe key  3) canonical origin/enum method before
// prompting  4) pre-upgrade cap keeps counting keep-alive conns  5) EVERY frame counts to the rate
// limit, unauth pings ignored, 1 MiB reassembly, out-queue cap  6) Host on plain requests
// 7) timingSafeEqual token compare  8) the 8 surviving mutants, each pinned by a real-socket test.
import { describe, expect, it, afterEach } from 'vitest';
import * as http from 'node:http';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createBridge, BRIDGE_LIMITS, __bridgeTest } from '../bridge/bridge';

const TOKEN = 't'.repeat(32);
const ASSETS = new Map<string, string>([['/', '<html>app</html>']]);

function httpGet(port: number, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET', headers }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode!, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function frame(op: number, payload: Buffer, opts: { fin?: boolean; mask?: boolean; rsv?: boolean } = {}): Buffer {
  const fin = opts.fin === false ? 0 : 0x80;
  const rsv = opts.rsv ? 0x40 : 0;
  const useMask = opts.mask !== false;
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  const mbit = useMask ? 0x80 : 0;
  if (payload.length < 126) header = Buffer.from([fin | rsv | op, mbit | payload.length]);
  else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = fin | rsv | op; header[1] = mbit | 126; header.writeUInt16BE(payload.length, 2); }
  else { header = Buffer.alloc(10); header[0] = fin | rsv | op; header[1] = mbit | 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
  if (!useMask) return Buffer.concat([header, payload]);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}
const textFrame = (text: string) => frame(1, Buffer.from(text, 'utf8'));

function rawUpgradeRaw(port: number, extra = '', headers: Record<string, string> = {}, version = '13', keyLen = 24): Promise<{ status: number; socket: net.Socket }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0);
    const h = { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, Connection: 'Upgrade', Upgrade: 'websocket', ...headers };
    const lines = ['GET /ws HTTP/1.1', ...Object.entries(h).map(([k, v]) => `${k}: ${v}`), `Sec-WebSocket-Key: ${crypto.randomBytes(keyLen).toString('base64')}`, `Sec-WebSocket-Version: ${version}`, '', ''];
    socket.on('connect', () => socket.write(lines.join('\r\n') + extra));
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const head = buf.toString('latin1');
      const m = /^HTTP\/1\.1 (\d+)/.exec(head);
      if (m && head.includes('\r\n\r\n')) resolve({ status: Number(m[1]), socket });
    });
    socket.on('error', reject);
    setTimeout(() => resolve({ status: 0, socket }), 800);
  });
}

function msgQueue(socket: net.Socket) {
  const frames: any[] = [];
  const waiters: Array<(m: any) => void> = [];
  let buf = Buffer.alloc(0);
  socket.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len) return;
      const payload = buf.subarray(off, off + len);
      const op = buf[0] & 0x0f;
      buf = buf.subarray(off + len);
      if (op !== 1) continue; // pongs etc. are not JSON messages
      const msg = JSON.parse(payload.toString('utf8'));
      const w = waiters.shift();
      if (w) w(msg); else frames.push(msg);
    }
  });
  return { next: (timeoutMs = 3000) => new Promise<any>((resolve, reject) => { const m = frames.shift(); if (m) { resolve(m); return; } const w = (msg: any) => { clearTimeout(timer); resolve(msg); }; waiters.push(w); const timer = setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); reject(new Error('queue timeout')); }, timeoutMs); }) };
}

async function authedSocket(b: { port: number }) {
  const { status, socket: s } = await rawUpgradeRaw(b.port);
  if (status !== 101) throw new Error('upgrade status ' + status);
  const q = msgQueue(s);
  s.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
  await q.next();
  return { s, q };
}

const closed = (socket: net.Socket) => new Promise<void>((resolve) => { socket.on('close', () => resolve()); setTimeout(() => resolve(), 4000); });

let bridge: Awaited<ReturnType<typeof createBridge>> | null = null;
async function start(over: Record<string, unknown> = {}) {
  bridge = await createBridge({ token: TOKEN, assets: ASSETS, alive: 'ok', consent: { ask: async () => 'deny' as const }, ...over });
  return bridge;
}
afterEach(async () => { await bridge?.close(); bridge = null; });

describe('QA1-1: settle by prompt identity', () => {
  it('a late answer to a timed-out prompt never settles a newer prompt with the same key', async () => {
    const resolvers: Array<(d: 'allow' | 'deny') => void> = [];
    const b = await start({ promptTimeoutMs: 300, consent: { ask: () => new Promise<'allow' | 'deny'>((r) => resolvers.push(r)) } });
    const { s, q } = await authedSocket(b);
    const req = (id: number) => JSON.stringify({ type: 'consent', id, origin: 'https://a.example.com', method: 'GET' });
    s.write(textFrame(req(1)));
    expect(await q.next()).toMatchObject({ id: 1, decision: 'deny' }); // timed out
    s.write(textFrame(req(2))); // same key, NEW prompt
    await new Promise((r) => setTimeout(r, 30));
    resolvers[0]('allow');      // late answer for prompt 1
    await expect(q.next(200)).rejects.toThrow(); // must settle NOTHING: prompt 2 still waits (its 300 ms timeout has not fired)
    expect(resolvers.length).toBe(2);
    resolvers[1]('allow');      // the real answer for prompt 2
    expect(await q.next()).toMatchObject({ id: 2, decision: 'allow' });
    s.destroy();
  });
});

describe('QA1-2/3: dedupe key and pre-prompt validation', () => {
  it('different methods on one origin open separate prompts; invalid origin/method never reach the prompter', async () => {
    const seen: Array<{ origin: string; method: string }> = [];
    const b = await start({ consent: { ask: async (spec: { origin: string; method: string }) => { seen.push(spec); return 'deny' as const; } } });
    const { s, q } = await authedSocket(b);
    const bad: Array<[number, string, string]> = [
      [1, 'https://a.example.com\x1b[2j', 'GET'],
      [2, 'https://a.example.com/x', 'GET'],           // origin must not carry a path
      [3, 'https://u@a.example.com', 'GET'],
      [4, 'http://a.example.com', 'GET'],
      [5, 'https://a.example.com', 'POST|GET'],
      [6, 'https://a.example.com', 'post'],
      [7, 'https://a.example.com\nHost: x', 'GET'],
    ];
    for (const [id, origin, method] of bad) s.write(textFrame(JSON.stringify({ type: 'consent', id, origin, method })));
    for (const [id] of bad) expect(await q.next()).toMatchObject({ id, decision: 'blocked' });
    expect(seen).toEqual([]); // nothing invalid reached the terminal
    s.write(textFrame(JSON.stringify({ type: 'consent', id: 8, origin: 'HTTPS://A.EXAMPLE.COM', method: 'GET' })));
    expect(await q.next()).toMatchObject({ id: 8, decision: 'deny' });
    s.write(textFrame(JSON.stringify({ type: 'consent', id: 9, origin: 'https://a.example.com', method: 'POST' })));
    expect(await q.next()).toMatchObject({ id: 9, decision: 'deny' });
    expect(seen.map(({ origin, method }) => ({ origin, method }))).toEqual([{ origin: 'https://a.example.com:443', method: 'GET' }, { origin: 'https://a.example.com:443', method: 'POST' }]); // canonical, separate prompts
    s.destroy();
  });
});

describe('QA1-4: pre-upgrade accounting keeps counting', () => {
  it('the cap counts keep-alive connections that already completed a request, and idle ones time out', async () => {
    const b = await start({ headerTimeoutMs: 250 });
    const agents: http.Agent[] = [];
    for (let i = 0; i < BRIDGE_LIMITS.maxPreUpgrade; i++) {
      const agent = new http.Agent({ keepAlive: true });
      agents.push(agent);
      const r = await new Promise<number>((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: b.port, path: '/alive', agent }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode!)); });
        req.on('error', reject);
        req.end();
      });
      expect(r).toBe(200);
    }
    // 8 keep-alive sockets still count: the 9th connection is destroyed at connect time
    const extra = net.connect(b.port, '127.0.0.1');
    await closed(extra);
    expect(extra.destroyed).toBe(true);
    // and after the idle reaper runs, a fresh connection survives a full round trip (not just connect)
    await new Promise((r) => setTimeout(r, 600));
    expect((await httpGet(b.port, '/alive')).status).toBe(200);
    for (const a of agents) a.destroy();
  });
});

describe('QA1-5: frame accounting, ping policy, reassembly, out-queue', () => {
  it('counts every frame: 121 messages in a second closes the socket', async () => {
    const b = await start();
    const { s } = await authedSocket(b);
    for (let i = 0; i < 121; i++) s.write(textFrame(JSON.stringify({ type: 'renew' })));
    await closed(s);
    expect(s.destroyed).toBe(true);
  });
  it('ignores unauthenticated pings (no pong) and still counts them', async () => {
    const b = await start({ authDeadlineMs: 20000 });
    const { status, socket: s } = await rawUpgradeRaw(b.port);
    expect(status).toBe(101);
    const q = msgQueue(s);
    let pongs = 0;
    s.on('data', (d) => { if ((d[0] & 0x0f) === 10) pongs++; }); // raw pong detection (msgQueue skips pongs)
    s.write(frame(9, Buffer.from('hi'))); // ping before auth
    await new Promise((r) => setTimeout(r, 150));
    expect(pongs).toBe(0); // unauthenticated pings are ignored
    for (let i = 0; i < 125; i++) s.write(frame(9, Buffer.alloc(0))); // ping flood
    await closed(s);
    expect(s.destroyed).toBe(true);
    await expect(q.next(300)).rejects.toThrow(); // no message ever arrived
  });
  it('kills binary/unknown opcodes, RSV-set, unmasked, fragmented and oversized control frames', async () => {
    const cases: Array<{ name: string; build: () => Buffer }> = [
      { name: 'binary', build: () => frame(2, Buffer.from('x')) },
      { name: 'rsv1', build: () => frame(1, Buffer.from('x'), { rsv: true }) },
      { name: 'unmasked', build: () => frame(1, Buffer.from('x'), { mask: false }) },
      { name: 'fragmented ping', build: () => frame(9, Buffer.from('x'), { fin: false }) },
      { name: 'oversized close', build: () => frame(8, Buffer.alloc(126)) },
    ];
    for (const c of cases) {
      const b = await start();
      const { s } = await authedSocket(b);
      s.write(c.build());
      await closed(s);
      expect(s.destroyed, c.name).toBe(true);
      s.destroy();
      await b.close();
      bridge = null;
    }
  });
  it('kills a reassembled message past 1 MiB', async () => {
    const b = await start();
    const { s } = await authedSocket(b);
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    s.write(frame(1, chunk, { fin: false }));
    for (let i = 0; i < 16; i++) s.write(frame(0, chunk, { fin: false })); // 17 * 64 KiB > 1 MiB
    await closed(s);
    expect(s.destroyed).toBe(true);
  });
  it('enforces the out-queue byte cap: overflow refuses, never buffers unbounded', async () => {
    let sends = 0;
    const b = await start({ writableLengthOf: () => (sends++ === 0 ? 0 : 1e9) }); // first frame (auth ok) passes, then the kernel buffer looks full
    const { s, q } = await authedSocket(b);
    s.write(textFrame(JSON.stringify({ type: 'consent', id: 1, origin: 'https://a.example.com', method: 'GET' })));
    await new Promise((r) => setTimeout(r, 150));
    await closed(s); // a dropped reply kills the connection rather than hanging the renderer
    expect(s.destroyed).toBe(true); // pins the kill: removing it leaves the socket open
    expect(__bridgeTest.droppedFrames(b)).toBeGreaterThanOrEqual(1);
    s.destroy();
  });
});

describe('QA1-6: Host checked on plain requests', () => {
  it('rejects a wrong Host on plain HTTP and accepts the exact bound host', async () => {
    const b = await start();
    expect((await httpGet(b.port, '/alive', { Host: 'evil.com' })).status).toBe(403);
    expect((await httpGet(b.port, '/', { Host: 'evil.com' })).status).toBe(403);
    expect((await httpGet(b.port, '/alive', { Host: `127.0.0.1:${b.port}` })).status).toBe(200);
  });
});

describe('QA2: protocol hygiene and remaining mutant gaps', () => {
  it('echoes a close frame before dying', async () => {
    const b = await start();
    const { s } = await authedSocket(b);
    let sawCloseEcho = false;
    s.on('data', (d) => { if ((d[0] & 0x0f) === 8) sawCloseEcho = true; });
    s.write(frame(8, Buffer.from([0x03, 0xe8]))); // 1000 normal closure
    await closed(s);
    expect(s.destroyed).toBe(true);
    expect(sawCloseEcho).toBe(true);
  });
  it('kills a text frame that is not valid UTF-8', async () => {
    const b = await start();
    const { s } = await authedSocket(b);
    s.write(frame(1, Buffer.from([0xff, 0xfe, 0xfd])));
    await closed(s);
    expect(s.destroyed).toBe(true);
  });
  it('reassembles a fragmented message (auth arrives in two fragments)', async () => {
    const b = await start();
    const { status, socket: s } = await rawUpgradeRaw(b.port);
    expect(status).toBe(101);
    const q = msgQueue(s);
    const text = JSON.stringify({ type: 'auth', token: TOKEN });
    const half = Math.floor(text.length / 2);
    s.write(frame(1, Buffer.from(text.slice(0, half)), { fin: false }));
    s.write(frame(0, Buffer.from(text.slice(half))));
    expect(await q.next()).toMatchObject({ type: 'authed' });
    s.destroy();
  });
  it('refuses Sec-WebSocket-Version other than 13 and a Key over 128 chars', async () => {
    const b = await start();
    const v12 = await rawUpgradeRaw(b.port, '', {}, '12');
    expect(v12.status).toBe(400);
    v12.socket.destroy();
    const longKey = await rawUpgradeRaw(b.port, '', {}, '13', 120); // base64 of 120 bytes > 128 chars
    expect(longKey.status).toBe(400);
    longKey.socket.destroy();
  });
  it('strips the query string on asset paths and refuses non-GET with 405', async () => {
    const b = await start();
    expect((await httpGet(b.port, '/?session=abc')).status).toBe(200);
    const posted = await new Promise<number>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: b.port, path: '/', method: 'POST', headers: { Host: `127.0.0.1:${b.port}` } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode!)); });
      req.on('error', reject);
      req.end('x');
    });
    expect(posted).toBe(405);
  });
  it('a rejecting consent ask() settles deny, and invalid ids never open a prompt', async () => {
    let asks = 0;
    const b = await start({ consent: { ask: async () => { asks++; throw new Error('terminal died'); } } });
    const { s, q } = await authedSocket(b);
    s.write(textFrame(JSON.stringify({ type: 'consent', id: 1, origin: 'https://a.example.com', method: 'GET' })));
    expect(await q.next()).toMatchObject({ id: 1, decision: 'deny' });
    for (const badId of ['abc', -1, 1.5, null]) s.write(textFrame(JSON.stringify({ type: 'consent', id: badId, origin: 'https://a.example.com', method: 'GET' })));
    await new Promise((r) => setTimeout(r, 150));
    expect(asks).toBe(1); // only the valid request ever prompted
    expect(s.destroyed).toBe(false); // invalid input is ignored, never fatal
    s.destroy();
  });
  it('close() settles every pending prompt deny and never hangs on the prompt timeout', async () => {
    const b = await start({ promptTimeoutMs: 60000, consent: { ask: () => new Promise(() => {}) } });
    const { s, q } = await authedSocket(b);
    s.write(textFrame(JSON.stringify({ type: 'consent', id: 1, origin: 'https://a.example.com', method: 'GET' })));
    await new Promise((r) => setTimeout(r, 50));
    const t0 = Date.now();
    const closing = b.close();
    bridge = null;
    expect(await q.next()).toMatchObject({ id: 1, decision: 'deny' }); // settled by close, not by the 60 s timer
    await closing;
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('QA1-8: leftover bytes after upgrade, max-session timer', () => {
  it('refuses an upgrade that arrives with extra bytes after the headers', async () => {
    const b = await start();
    const { status, socket } = await rawUpgradeRaw(b.port, 'GARBAGE');
    expect(status).not.toBe(101);
    socket.destroy();
  });
  it('reaps a keep-alive socket that goes SILENT after a response (QA1 r2: pins the response re-arm)', async () => {
    const b = await start({ headerTimeoutMs: 400 });
    const s = net.connect(b.port, '127.0.0.1');
    let responded = false;
    s.on('connect', () => s.write(`GET /alive HTTP/1.1\r\nHost: 127.0.0.1:${b.port}\r\n\r\n`));
    s.on('data', () => { responded = true; }); // then total silence: no more bytes ever
    const t0 = Date.now();
    await closed(s);
    expect(responded).toBe(true);
    expect(s.destroyed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3000); // the response re-arm reaped it, not Node's 60 s default
  });
  it('a header trickled one byte per half-timeout still dies at its one clock (QA1 r3)', async () => {
    const b = await start({ headerTimeoutMs: 400 });
    const s = net.connect(b.port, '127.0.0.1');
    // The bridge destroys this socket mid-drip, so the client can see ECONNRESET or EPIPE on the next write. That reset is
    // the expected end of the case, not a failure: without a listener Node raises it as an unhandled 'error' event and the
    // whole run dies. The listener swallows it, so the case still cannot tell a clean FIN from a reset - recorded as
    // bridge-harness-client-reset-swallowed in docs/ledgers/known-gaps.json rather than left implicit.
    s.on('error', () => {});
    let t0 = 0;
    // a valid-but-never-finished header block: the parser stays in headers, only the bridge clock can kill it
    s.on('connect', () => { t0 = Date.now(); s.write('GET / HTTP/1.1\r\nX-Fill: '); }); // first byte starts the ONE header clock
    const drip = setInterval(() => { if (!s.destroyed) s.write('A'); }, 200); // bytes every timeout/2 must NOT reset it
    await closed(s);
    clearInterval(drip);
    expect(s.destroyed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1200); // died at ~400 ms from the first byte, not on the drip
  });
  it('a slow-dribbled header finishing within the per-request deadline survives', async () => {
    const b = await start({ headerTimeoutMs: 400 });
    const s = net.connect(b.port, '127.0.0.1');
    await new Promise((r) => setTimeout(r, 350)); // almost at the 400 ms connect clock, still idle
    s.write('GE'); // first byte: the per-request clock starts here, so the connect clock cannot kill mid-request
    await new Promise((r) => setTimeout(r, 150)); // 500 ms since connect, 150 ms since first byte: inside the deadline
    expect(s.destroyed).toBe(false);
    s.write(`T /alive HTTP/1.1\r\nHost: 127.0.0.1:${b.port}\r\n\r\n`);
    let body = '';
    s.on('data', (d) => { body += d.toString('latin1'); });
    await new Promise((r) => setTimeout(r, 200));
    expect(body).toContain('200');
    s.destroy();
  });
  it('a socket that connects and sends nothing dies on the connect clock (QA2)', async () => {
    const b = await start({ headerTimeoutMs: 400 });
    const s = net.connect(b.port, '127.0.0.1');
    const t0 = Date.now();
    await closed(s);
    expect(s.destroyed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000); // reaped by the bridge connect clock, not any OS/Node default
  });
  it('reaps a keep-alive socket that stalls on a half-finished next request (QA1 r2)', async () => {
    const b = await start({ headerTimeoutMs: 400 });
    const s = net.connect(b.port, '127.0.0.1');
    let responded = false;
    s.on('connect', () => s.write(`GET /alive HTTP/1.1\r\nHost: 127.0.0.1:${b.port}\r\n\r\n`));
    s.on('data', () => { if (!responded) { responded = true; s.write('GET / HT'); } }); // then silence mid-headers
    const t0 = Date.now();
    await closed(s);
    expect(responded).toBe(true);
    expect(s.destroyed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3000); // the re-armed clock reaped it, not Node's 60 s default
  });
  it('rejects a same-length wrong token (constant-time compare cannot be bypassed by length)', async () => {
    const b = await start();
    const { status, socket: s } = await rawUpgradeRaw(b.port);
    expect(status).toBe(101);
    s.write(textFrame(JSON.stringify({ type: 'auth', token: 'u'.repeat(32) }))); // 32 chars, wrong
    await closed(s);
    expect(s.destroyed).toBe(true);
  });
  it('the absolute session ceiling kills a session whose lease is fresh', async () => {
    const b = await start({ leaseExpiryMs: 2000, maxSessionMs: 600 }); // ceiling lands LONG before the lease can
    const { s } = await authedSocket(b);
    const t0 = Date.now();
    await new Promise((r) => setTimeout(r, 500));
    expect(s.destroyed).toBe(false); // alive just before the ceiling
    await closed(s);
    expect(s.destroyed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1600); // died at ~600 ms on the ceiling, BEFORE the 2 s lease could
  });
  it('still revokes on the lease when renewals stop before the ceiling', async () => {
    const b = await start({ leaseExpiryMs: 400, maxSessionMs: 5000 }); // the ceiling cannot fire first
    const { s } = await authedSocket(b);
    const t0 = Date.now();
    await closed(s); // no renewals at all: only the lease can kill this
    expect(s.destroyed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2500); // ~the lease path, nowhere near the 5 s ceiling
  });
});
