// @vitest-environment node
// Real Wi-Fi mode, slice 4 stage 2: the bridge records consent answers as grants (plan rev 3 slice 4:
// grant binding session/project/board/run, GET-only default, mutate lines, grant-from-renderer ignored,
// lease + 8h + disconnect revocation). Grants live in the engine's GrantRegistry (approved slice 1);
// these tests pin the BRIDGE wiring through real sockets.
import { describe, expect, it, afterEach } from 'vitest';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createBridge, __bridgeTest, Bridge } from '../bridge/bridge';
import { GrantRegistry } from '../simulation/realmode/netPolicy';

const TOKEN = 't'.repeat(32);
const ASSETS = new Map<string, string>([['/', '<html>app</html>'], ['/index.html', '<html>app</html>']]);
const ORIGIN = 'https://a.example.com:443';

function rawUpgrade(port: number, headers: Record<string, string>): Promise<{ status: number; socket: net.Socket }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0);
    const lines = ['GET /ws HTTP/1.1', ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
      `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', '', ''];
    socket.on('connect', () => socket.write(lines.join('\r\n')));
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const head = buf.toString('latin1');
      const m = /^HTTP\/1\.1 (\d+)/.exec(head);
      if (m && head.includes('\r\n\r\n')) resolve({ status: Number(m[1]), socket });
    });
    socket.on('error', reject);
  });
}
function textFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
  else { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 0x80 | 126; header.writeUInt16BE(payload.length, 2); }
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}
function msgQueue(socket: net.Socket) {
  let buf = Buffer.alloc(0);
  const frames: any[] = [];
  const waiters: Array<(m: any) => void> = [];
  socket.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + len) return;
      const msg = JSON.parse(buf.subarray(off, off + len).toString('utf8'));
      buf = buf.subarray(off + len);
      const w = waiters.shift();
      if (w) w(msg); else frames.push(msg);
    }
  });
  return { next: () => new Promise<any>((resolve, reject) => { const m = frames.shift(); if (m) resolve(m); else { waiters.push(resolve); setTimeout(() => reject(new Error('queue timeout')), 3000); } }) };
}
async function authedSocket(b: Bridge) {
  const { status, socket: s } = await rawUpgrade(b.port, { Host: `127.0.0.1:${b.port}`, Origin: `http://127.0.0.1:${b.port}`, Connection: 'Upgrade', Upgrade: 'websocket' });
  if (status !== 101) throw new Error('upgrade status ' + status);
  const q = msgQueue(s);
  s.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
  await q.next();
  return { s, q };
}

let bridges: Bridge[] = [];
async function start(over: Record<string, unknown> = {}) {
  const b = await createBridge({ token: TOKEN, assets: ASSETS, alive: 'ok', consent: { ask: async () => 'deny' as const }, ...over });
  bridges.push(b);
  return b;
}
afterEach(async () => { for (const b of bridges) await b.close(); bridges = []; });

const consentReq = (id: number, origin: string, method = 'GET') => JSON.stringify({ type: 'consent', id, origin, method });
const allowed = async (b: Bridge, origin = ORIGIN, method = 'GET') => {
  const { s, q } = await authedSocket(b);
  s.write(textFrame(consentReq(1, origin, method)));
  const r = await q.next();
  return { s, q, r };
};
const isAllowed = (b: Bridge, origin: string, method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') =>
  __bridgeTest.isAllowed(b, origin, method);
const bookCounts = (b: Bridge) => __bridgeTest.bookCounts(b); // {live, revoked} - counters, no retained books (v2)
const untilBookRevoked = async (b: Bridge) => {
  for (let i = 0; i < 50; i++) { if (bookCounts(b).revoked > 0) return; await new Promise((r) => setTimeout(r, 30)); }
  throw new Error('no revoked book');
};

describe('bridge grants wiring', () => {
  it('an allowed GET grants GET and HEAD on that origin, nothing else', async () => {
    const b = await start({ consent: { ask: async () => 'allow' as const } });
    const { s, r } = await allowed(b);
    expect(r).toMatchObject({ type: 'consent-result', id: 1, decision: 'allow' });
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok');
    expect(isAllowed(b, ORIGIN, 'HEAD')).toBe('ok');
    expect(isAllowed(b, ORIGIN, 'POST')).toBe('blocked');
    expect(isAllowed(b, 'https://other.example.com:443', 'GET')).toBe('blocked');
    s.destroy();
  });
  it('an allowed POST grants exactly POST: a mutate grant implies no reads (GET-only default)', async () => {
    const b = await start({ consent: { ask: async () => 'allow' as const } });
    const { s } = await allowed(b, ORIGIN, 'POST');
    expect(isAllowed(b, ORIGIN, 'POST')).toBe('ok');
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    expect(isAllowed(b, ORIGIN, 'HEAD')).toBe('blocked');
    s.destroy();
  });
  it('a denied prompt grants nothing', async () => {
    const b = await start({ consent: { ask: async () => 'deny' as const } });
    const { s } = await allowed(b);
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    s.destroy();
  });
  it('a timed-out prompt grants nothing', async () => {
    const b = await start({ promptTimeoutMs: 40, consent: { ask: () => new Promise(() => {}) } });
    const { s, q } = await authedSocket(b);
    s.write(textFrame(consentReq(1, ORIGIN)));
    expect(await q.next()).toMatchObject({ decision: 'deny' });
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    s.destroy();
  });
  it('a renderer grant frame is ignored: only the terminal prompt creates grants', async () => {
    const b = await start();
    const { s } = await authedSocket(b);
    s.write(textFrame(JSON.stringify({ type: 'grant', origin: ORIGIN, method: 'GET' })));
    await new Promise((r) => setTimeout(r, 60));
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    s.destroy();
  });
  it('disconnect revokes that connection book; with no live connection every check is blocked', async () => {
    const b = await start({ consent: { ask: async () => 'allow' as const } });
    const { s } = await allowed(b);
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok');
    s.destroy();
    await untilBookRevoked(b);
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked'); // no authed connection, no book to consult
  });
  it('lease expiry revokes the connection book', async () => {
    const b = await start({ leaseExpiryMs: 60, consent: { ask: async () => 'allow' as const } });
    const { s } = await allowed(b);
    await untilBookRevoked(b);
    s.destroy();
  });
  it('the absolute session cap revokes the connection book', async () => {
    const b = await start({ maxSessionMs: 60, consent: { ask: async () => 'allow' as const } });
    const { s } = await allowed(b);
    await untilBookRevoked(b);
    s.destroy();
  });
  it('hidden past the limit kills the connection (advisory, renderer-asserted); visible disarms it', async () => {
    const b = await start({ hiddenRevokeMs: 100, consent: { ask: async () => 'allow' as const } });
    const { s } = await allowed(b);
    const closedOnce = new Promise<void>((r) => s.on('close', () => r()));
    s.write(textFrame(JSON.stringify({ type: 'hidden' }))); // first hidden arms the clock: t=0
    await new Promise((r) => setTimeout(r, 50)); // t=50, before the 100ms limit
    s.write(textFrame(JSON.stringify({ type: 'visible' }))); // disarm before the limit
    await new Promise((r) => setTimeout(r, 150)); // well past the limit had it stayed armed
    expect(s.destroyed).toBe(false);
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok');
    s.write(textFrame(JSON.stringify({ type: 'hidden' }))); // second hidden arms a fresh clock: t=0
    await new Promise((r) => setTimeout(r, 50)); // t=50
    s.write(textFrame(JSON.stringify({ type: 'hidden' }))); // repeated: must NOT re-arm - the FIRST timer stands (v2)
    await new Promise((r) => setTimeout(r, 75)); // t=125: past the first timer's 100ms, before a re-armed 150ms
    expect(s.destroyed).toBe(true); // killed on the FIRST timer; a re-arm would still be waiting
    await closedOnce;
    await untilBookRevoked(b);
    // A fresh connection gets a fresh live book: hidden-timeout does not poison later sessions.
    const again = await allowed(b);
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok');
    again.s.destroy();
  });
  it('bridge.revokeGrants() (the terminal revoke line) revokes the live connection book immediately', async () => {
    const b = await start({ consent: { ask: async () => 'allow' as const } });
    const { s } = await allowed(b);
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok');
    b.revokeGrants();
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('revoked'); // connection alive, its book latched revoked
    s.destroy();
  });
  it('a later session is never poisoned by an earlier revocation (QA2: the revoked latch is per connection)', async () => {
    const b = await start({ consent: { ask: async () => 'allow' as const } });
    const one = await allowed(b); // session 1 consents
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok');
    one.s.destroy(); // session 1 disconnects
    await untilBookRevoked(b);
    const two = await allowed(b); // session 2 authenticates and consents
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('ok'); // allowed on session 2's fresh book
    expect(bookCounts(b)).toEqual({ live: 1, revoked: 1 }); // session 1's book stays revoked, session 2 lives
    two.s.destroy();
  });
  it('an allow arriving after the prompt timed out writes no grant (QA2: settle by live prompt only)', async () => {
    let seenSignal: AbortSignal | undefined;
    const b = await start({
      promptTimeoutMs: 60,
      consent: { ask: (_spec: unknown, signal?: AbortSignal) => { seenSignal = signal; return new Promise<'allow' | 'deny'>((r) => setTimeout(() => r('allow'), 150)); } }, // too late
    });
    const { s, q } = await authedSocket(b);
    s.write(textFrame(consentReq(1, ORIGIN)));
    expect(await q.next()).toMatchObject({ id: 1, decision: 'deny' }); // the renderer was told deny
    expect(seenSignal?.aborted).toBe(true); // and the terminal's pending prompt was cancelled with the timeout (QA1)
    await new Promise((r) => setTimeout(r, 200)); // the late allow has landed by now
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked'); // and it granted nothing
    s.destroy();
  });
  it('a refused grant write fails closed: at the per-book origin cap the waiter hears deny, not allow (QA1)', async () => {
    const b = await start({ consent: { ask: async () => 'allow' as const }, maxPromptsPerMin: 1000 });
    const { s, q } = await authedSocket(b);
    let id = 0;
    for (let i = 0; i < 64; i++) { // LIMITS.grantOriginsPerBook distinct origins all land
      s.write(textFrame(consentReq(++id, `https://o${i}.example.com:443`)));
      expect((await q.next()).decision).toBe('allow');
    }
    expect(isAllowed(b, 'https://o0.example.com:443', 'GET')).toBe('ok');
    s.write(textFrame(consentReq(++id, 'https://one-too-many.example.com:443'))); // 65th: grant() throws at the cap
    expect((await q.next()).decision).toBe('deny'); // the prompter said allow; the refused write turns it into deny
    expect(isAllowed(b, 'https://one-too-many.example.com:443', 'GET')).toBe('blocked');
    s.destroy();
  });
  it('a prompter resolving anything but exactly allow denies and grants nothing (QA1: d === allow)', async () => {
    const b = await start({ consent: { ask: async () => 'ALLOW' as unknown as 'allow' } }); // truthy, wrong case
    const { s, q } = await authedSocket(b);
    s.write(textFrame(consentReq(1, ORIGIN)));
    expect(await q.next()).toMatchObject({ id: 1, decision: 'deny' });
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    s.destroy();
  });
  it('grants bind the board dimension: a bridge on another board sees nothing (QA1: boardId pinned)', async () => {
    const registry = new GrantRegistry();
    const a = await start({ grants: registry, boardId: 'board-1', consent: { ask: async () => 'allow' as const } });
    const b = await start({ grants: registry, boardId: 'board-2' });
    const { s } = await allowed(a);
    expect(isAllowed(a, ORIGIN, 'GET')).toBe('ok');
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    s.destroy();
  });
  it('grants bind the (project, board, run) triple: another run in the same registry sees nothing', async () => {
    const registry = new GrantRegistry();
    const a = await start({ grants: registry, runId: 'run-a', consent: { ask: async () => 'allow' as const } });
    const b = await start({ grants: registry, runId: 'run-b' });
    const { s } = await allowed(a);
    expect(isAllowed(a, ORIGIN, 'GET')).toBe('ok');
    expect(isAllowed(b, ORIGIN, 'GET')).toBe('blocked');
    s.destroy();
  });
});
