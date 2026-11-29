// @vitest-environment node
// Real Wi-Fi mode, slice 5 stage A: the bridge net broker. A {type:'net'} frame is grant-checked on every
// request against the connection's book, dispatched through an injected transport seam, aborted on revoke /
// disconnect / lease / 8h / hidden kill, capped per connection, and a late result after abort is dropped.
// v1 carries method + url only: a frame with a body or headers is refused loudly (the transport sends none).
// Real Wi-Fi mode, slice 4 stage 2: the bridge records consent answers as grants (plan rev 3 slice 4:
// grant binding session/project/board/run, GET-only default, mutate lines, grant-from-renderer ignored,
// lease + 8h + disconnect revocation). Grants live in the engine's GrantRegistry (approved slice 1);
// these tests pin the BRIDGE wiring through real sockets.
import { describe, expect, it, afterEach } from 'vitest';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createBridge, Bridge } from '../bridge/bridge';
import type { TransportResult } from '../bridge/transport';
import type { OriginGrant } from '../simulation/realmode/netPolicy';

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


type Call = { url: string; method: string; grants: readonly OriginGrant[]; signal: AbortSignal; settle: (r: TransportResult) => void };
let bridges: Bridge[] = [];
function makeTransport() {
  const calls: Call[] = [];
  const transport = (url: string, method: string, o: { grants: readonly OriginGrant[]; signal: AbortSignal }) =>
    new Promise<TransportResult>((resolve) => { calls.push({ url, method, grants: o.grants, signal: o.signal, settle: resolve }); });
  return { calls, transport };
}
const ok200 = (body = 'hi'): TransportResult => ({ ok: true, status: 200, headers: { 'content-type': 'text/plain' }, body: Buffer.from(body) });
async function start(over: Record<string, unknown> = {}) {
  const t = makeTransport();
  const b = await createBridge({ token: TOKEN, assets: ASSETS, alive: 'ok', consent: { ask: async () => 'allow' as const }, netTransport: t.transport, ...over });
  bridges.push(b);
  return { b, t };
}
afterEach(async () => { for (const b of bridges) await b.close(); bridges = []; });

const consentReq = (id: number, origin: string, method = 'GET') => JSON.stringify({ type: 'consent', id, origin, method });
const netReq = (id: number, url: string, method = 'GET', extra: Record<string, unknown> = {}) => JSON.stringify({ type: 'net', id, url, method, ...extra });
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
async function granted(b: Bridge, method = 'GET') {
  const { s, q } = await authedSocket(b);
  s.write(textFrame(consentReq(1, ORIGIN, method)));
  expect((await q.next()).decision).toBe('allow');
  return { s, q };
}

describe('bridge net broker', () => {
  it('a granted GET reaches the transport with the book grants and the result is stamped and base64-encoded', async () => {
    let t = 5000;
    const { b, t: tr } = await start({ now: () => t });
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(7, `${ORIGIN}/data?x=1`)));
    await tick();
    expect(tr.calls.length).toBe(1);
    expect(tr.calls[0].url).toBe(`${ORIGIN}/data?x=1`);
    expect(tr.calls[0].method).toBe('GET');
    expect(tr.calls[0].grants.some((g) => g.origin.host === 'a.example.com' && g.methods.has('GET'))).toBe(true);
    t = 5123;
    tr.calls[0].settle(ok200('hello'));
    const r = await q.next();
    expect(r).toMatchObject({ type: 'net-result', id: 7, ok: true, status: 200, tRealMs: 5123 });
    expect(Buffer.from(r.bodyB64, 'base64').toString()).toBe('hello');
    s.destroy();
  });
  it('no grant: blocked and the transport is never called', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await authedSocket(b);
    s.write(textFrame(netReq(1, `${ORIGIN}/x`)));
    expect(await q.next()).toMatchObject({ type: 'net-result', id: 1, ok: false, code: 'blocked' });
    expect(tr.calls.length).toBe(0);
    s.destroy();
  });
  it('a method the grant does not cover is blocked (GET granted, POST asked)', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(2, `${ORIGIN}/x`, 'POST')));
    expect(await q.next()).toMatchObject({ id: 2, ok: false, code: 'blocked' });
    expect(tr.calls.length).toBe(0);
    s.destroy();
  });
  it('an ungranted origin is blocked even though another origin is granted', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(3, 'https://other.example.com:443/x')));
    expect(await q.next()).toMatchObject({ id: 3, ok: false, code: 'blocked' });
    expect(tr.calls.length).toBe(0);
    s.destroy();
  });
  it('a frame carrying a body or headers is refused loudly (v1 sends neither)', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(4, `${ORIGIN}/x`, 'GET', { body: 'secret' })));
    expect(await q.next()).toMatchObject({ id: 4, ok: false, code: 'blocked' });
    s.write(textFrame(netReq(5, `${ORIGIN}/x`, 'GET', { headers: { authorization: 'x' } })));
    expect(await q.next()).toMatchObject({ id: 5, ok: false, code: 'blocked' });
    expect(tr.calls.length).toBe(0);
    s.destroy();
  });
  it('transport error codes pass through (timeout, tls, dns, no-network, aborted->revoked is separate)', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    const codes = ['timeout', 'tls', 'dns', 'no-network'] as const;
    for (let i = 0; i < codes.length; i++) {
      s.write(textFrame(netReq(10 + i, `${ORIGIN}/x`)));
      await tick();
      tr.calls[i].settle({ ok: false, code: codes[i], reason: 'r' });
      expect(await q.next()).toMatchObject({ id: 10 + i, ok: false, code: codes[i] });
    }
    s.destroy();
  });
  it('a transport that reports aborted is answered revoked (never a success, never a raw aborted code)', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(3, `${ORIGIN}/x`)));
    await tick();
    tr.calls[0].settle({ ok: false, code: 'aborted', reason: 'a' });
    expect(await q.next()).toMatchObject({ id: 3, ok: false, code: 'revoked' });
    s.destroy();
  });
  it('a request id already in flight is blocked (no second dispatch, the first still completes)', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(4, `${ORIGIN}/a`)));
    await tick();
    s.write(textFrame(netReq(4, `${ORIGIN}/b`)));
    expect(await q.next()).toMatchObject({ id: 4, ok: false, code: 'blocked' });
    expect(tr.calls.length).toBe(1);
    tr.calls[0].settle(ok200('first'));
    expect(await q.next()).toMatchObject({ id: 4, ok: true, status: 200 });
    s.destroy();
  });
  it('a response too big for one frame is refused as blocked and the connection survives', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(5, `${ORIGIN}/big`)));
    await tick();
    tr.calls[0].settle(ok200('x'.repeat(70000)));
    expect(await q.next()).toMatchObject({ id: 5, ok: false, code: 'blocked', reason: expect.stringMatching(/too large/) });
    s.write(textFrame(netReq(6, `${ORIGIN}/small`)));
    await tick();
    tr.calls[1].settle(ok200('fine'));
    expect(await q.next()).toMatchObject({ id: 6, ok: true });
    s.destroy();
  });
  it('the size cap counts BYTES of the whole frame: a non-ASCII header that is small in characters but big in UTF-8 is refused, connection survives', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(8, `${ORIGIN}/wide`)));
    await tick();
    // 16000 'é' = 16000 chars but 32000 bytes; body 32000 bytes -> base64 ~42667: ~58.7K chars (passes a char check), ~75K bytes.
    tr.calls[0].settle({ ok: true, status: 200, headers: { 'x-wide': 'é'.repeat(16000) }, body: Buffer.alloc(32000, 0x61) });
    expect(await q.next()).toMatchObject({ id: 8, ok: false, code: 'blocked', reason: expect.stringMatching(/too large/) });
    s.write(textFrame(netReq(9, `${ORIGIN}/after`)));
    await tick();
    tr.calls[1].settle(ok200('still alive'));
    expect(await q.next()).toMatchObject({ id: 9, ok: true });
    s.destroy();
  });
  it('boundary: a reply whose frame is just under the byte cap is delivered, just over is blocked (tRealMs and the 14-byte ws header counted)', async () => {
    const { b, t: tr } = await start({ now: () => 1_700_000_000_000 });
    const { s, q } = await granted(b);
    const frameBytes = (n: number) => Buffer.byteLength(JSON.stringify({ type: 'net-result', id: 10, ok: true, status: 200, headers: {}, bodyB64: Buffer.alloc(n, 0x61).toString('base64'), tRealMs: 1_700_000_000_000 })) + 14;
    let n = 40000; while (frameBytes(n + 3) <= 60000) n += 3; // largest body (multiple of 3) that still fits
    s.write(textFrame(netReq(10, `${ORIGIN}/fit`)));
    await tick();
    tr.calls[0].settle({ ok: true, status: 200, headers: {}, body: Buffer.alloc(n, 0x61) });
    expect(await q.next()).toMatchObject({ id: 10, ok: true, status: 200 });
    s.write(textFrame(netReq(10, `${ORIGIN}/over`)));
    await tick();
    tr.calls[1].settle({ ok: true, status: 200, headers: {}, body: Buffer.alloc(n + 3, 0x61) });
    expect(await q.next()).toMatchObject({ id: 10, ok: false, code: 'blocked' });
    s.destroy();
  });
  it('revokeGrants() aborts the in-flight request, replies revoked once, and drops the late result', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(8, `${ORIGIN}/slow`)));
    await tick();
    expect(tr.calls[0].signal.aborted).toBe(false);
    b.revokeGrants();
    expect(tr.calls[0].signal.aborted).toBe(true);
    expect(await q.next()).toMatchObject({ id: 8, ok: false, code: 'revoked' });
    tr.calls[0].settle(ok200('late')); // the transport answers anyway
    await tick();
    s.write(textFrame(JSON.stringify({ type: 'renew' })));
    await tick();
    await expect(Promise.race([q.next(), tick(150).then(() => 'none')])).resolves.toBe('none'); // nothing more arrived
    s.destroy();
  });
  it('a request after revokeGrants() is blocked as revoked and never dispatched', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    b.revokeGrants();
    s.write(textFrame(netReq(9, `${ORIGIN}/x`)));
    expect(await q.next()).toMatchObject({ id: 9, ok: false, code: 'revoked' });
    expect(tr.calls.length).toBe(0);
    s.destroy();
  });
  it('disconnect aborts every in-flight request', async () => {
    const { b, t: tr } = await start();
    const { s } = await granted(b);
    s.write(textFrame(netReq(1, `${ORIGIN}/a`)));
    s.write(textFrame(netReq(2, `${ORIGIN}/b`)));
    await tick(100);
    expect(tr.calls.length).toBe(2);
    s.destroy();
    await tick(120);
    expect(tr.calls.every((c) => c.signal.aborted)).toBe(true);
  });
  it('lease expiry aborts the in-flight request', async () => {
    const { b, t: tr } = await start({ leaseExpiryMs: 150 });
    const { s } = await granted(b);
    s.write(textFrame(netReq(1, `${ORIGIN}/a`)));
    await tick(400);
    expect(tr.calls[0].signal.aborted).toBe(true);
    s.destroy();
  });
  it('caps in-flight requests per connection at 8; the 9th is blocked, a completion frees a slot', async () => {
    const { b, t: tr } = await start();
    const { s, q } = await granted(b);
    for (let i = 0; i < 8; i++) s.write(textFrame(netReq(100 + i, `${ORIGIN}/p${i}`)));
    await tick(80);
    expect(tr.calls.length).toBe(8);
    s.write(textFrame(netReq(200, `${ORIGIN}/nine`)));
    expect(await q.next()).toMatchObject({ id: 200, ok: false, code: 'blocked' });
    expect(tr.calls.length).toBe(8);
    tr.calls[0].settle(ok200());
    expect(await q.next()).toMatchObject({ id: 100, ok: true });
    s.write(textFrame(netReq(201, `${ORIGIN}/after`)));
    await tick(80);
    expect(tr.calls.length).toBe(9);
    s.destroy();
  });
  it('malformed net frames (non-integer id, non-string url/method) are ignored and dispatch nothing', async () => {
    const { b, t: tr } = await start();
    const { s } = await granted(b);
    s.write(textFrame(JSON.stringify({ type: 'net', id: 'x', url: `${ORIGIN}/`, method: 'GET' })));
    s.write(textFrame(JSON.stringify({ type: 'net', id: 1, url: 5, method: 'GET' })));
    s.write(textFrame(JSON.stringify({ type: 'net', id: 2, url: `${ORIGIN}/`, method: 7 })));
    await tick(80);
    expect(tr.calls.length).toBe(0);
    s.destroy();
  });
  it('a transport that throws becomes no-network, never a crash', async () => {
    const { b } = await start({ netTransport: async () => { throw new Error('boom'); } });
    const { s, q } = await granted(b);
    s.write(textFrame(netReq(1, `${ORIGIN}/x`)));
    expect(await q.next()).toMatchObject({ id: 1, ok: false, code: 'no-network' });
    s.destroy();
  });
});
