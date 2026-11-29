// @vitest-environment node
// Real Wi-Fi mode slice 5 stage D: bridge broker + renderer netClient over a real loopback WebSocket, with a
// controllable transport fake (NO real network). Pins the fail-closed cases from wifi-real-mode-design.md 4.7:
// (a) network loss, (b) revoke, (c) bridge restart, (d) firmware timeout with the late response suppressed,
// plus the start-up case: with no bridge and no grant the engine is Simulated and refuses 'real'.
// UNVERIFIED here: the engine leg of a real-mode request (the engine only has requestAsync in simulated mode;
// the combined path is slice 7) and real Windows/macOS/Electron behaviour.
import { afterEach, describe, expect, it } from 'vitest';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createBridge, Bridge } from '../bridge/bridge';
import { createNetClient, NetClient } from '../bridge/netClient';
import { RadioEngine } from '../simulation/radio/engine';
import type { TransportResult } from '../bridge/transport';

const TOKEN = 't'.repeat(32);
const ASSETS = new Map<string, string>([['/', 'x'], ['/index.html', 'x']]);
const ORIGIN = 'https://a.example.com:443';
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

function upgrade(port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => { /* expected resets */ });
    let buf = '';
    socket.on('connect', () => socket.write(['GET /ws HTTP/1.1', `Host: 127.0.0.1:${port}`, `Origin: http://127.0.0.1:${port}`, 'Connection: Upgrade', 'Upgrade: websocket',
      `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', '', ''].join('\r\n')));
    const onData = (d: Buffer) => { buf += d.toString('latin1'); if (buf.includes('\r\n\r\n')) { socket.off('data', onData); /^HTTP\/1\.1 101/.test(buf) ? resolve(socket) : reject(new Error('upgrade refused')); } };
    socket.on('data', onData);
    setTimeout(() => reject(new Error('upgrade timeout')), 3000);
  });
}
function textFrame(text: string): Buffer {
  const p = Buffer.from(text, 'utf8'); const mask = crypto.randomBytes(4);
  const header = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : Buffer.from([0x81, 0x80 | 126, p.length >> 8, p.length & 255]);
  const m = Buffer.from(p); for (let i = 0; i < m.length; i++) m[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, m]);
}
/** Parse server text frames and hand each to cb (a plain callback pump, no waiters to go stale). */
function pump(socket: net.Socket, cb: (text: string) => void) {
  let buf = Buffer.alloc(0);
  socket.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 0x7f; let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      if (buf.length < off + len) return;
      cb(buf.subarray(off, off + len).toString('utf8'));
      buf = buf.subarray(off + len);
    }
  });
}

type Call = { url: string; signal: AbortSignal; settle: (r: TransportResult) => void };
let bridges: Bridge[] = [];
let sockets: net.Socket[] = [];
afterEach(async () => { for (const s of sockets) s.destroy(); sockets = []; for (const b of bridges) await b.close(); bridges = []; });

async function rig(opts: { timeoutMs?: number } = {}) {
  const calls: Call[] = [];
  const b = await createBridge({ token: TOKEN, assets: ASSETS, alive: 'ok', consent: { ask: async () => 'allow' as const },
    netTransport: (url, _m, o) => new Promise<TransportResult>((resolve) => { calls.push({ url, signal: o.signal, settle: resolve }); }) });
  bridges.push(b);
  const s = await upgrade(b.port); sockets.push(s);
  const client: NetClient = createNetClient({ send: (f) => { s.write(textFrame(f)); }, timeoutMs: opts.timeoutMs ?? 2000 });
  const control: Array<Record<string, unknown>> = [];
  pump(s, (t) => { const m = JSON.parse(t); if (m.type === 'net-result') client.onMessage(t); else control.push(m); });
  s.on('close', () => client.onClose());
  s.on('end', () => client.onClose());
  s.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
  await tick();
  s.write(textFrame(JSON.stringify({ type: 'consent', id: 900, origin: ORIGIN, method: 'GET' })));
  await tick();
  expect(control.some((m) => m.type === 'consent-result' && m.decision === 'allow')).toBe(true);
  return { b, s, client, calls };
}
const ok = (body: string): TransportResult => ({ ok: true, status: 200, headers: {}, body: Buffer.from(body) });

describe('fail closed end to end (bridge + netClient, fake transport)', () => {
  it('happy path: a granted GET returns the real-stamped body', async () => {
    const { client, calls } = await rig();
    const p = client.request(`${ORIGIN}/ok`, 'GET');
    await tick(); calls[0].settle(ok('hello'));
    const r = await p;
    expect(r).toMatchObject({ ok: true, status: 200, body: 'hello' });
    expect((r as { tRealMs: number }).tRealMs).toBeGreaterThan(1_000_000_000_000);
  });
  it('(a) network loss: the transport failing surfaces as no-network, not a success', async () => {
    const { client, calls } = await rig();
    const p = client.request(`${ORIGIN}/x`, 'GET');
    await tick(); calls[0].settle({ ok: false, code: 'no-network', reason: 'offline' });
    expect(await p).toMatchObject({ ok: false, code: 'no-network' });
  });
  it('(b) revoke: in-flight request ends revoked and aborted, the late body is never delivered, and a new request is revoked', async () => {
    const { b, client, calls } = await rig();
    const p = client.request(`${ORIGIN}/x`, 'GET');
    await tick();
    b.revokeGrants();
    expect(await p).toMatchObject({ ok: false, code: 'revoked' });
    expect(calls[0].signal.aborted).toBe(true);
    calls[0].settle(ok('late secret'));
    await tick();
    expect(client.pending()).toBe(0);
    expect(await client.request(`${ORIGIN}/y`, 'GET')).toMatchObject({ ok: false, code: 'revoked' });
    expect(calls.length).toBe(1); // the post-revoke request never reached the transport
  });
  it('(c) bridge restart: pending requests end no-network, new requests fail without being sent, and the old bridge grants do not carry over', async () => {
    const { b, s, client, calls } = await rig();
    const p = client.request(`${ORIGIN}/x`, 'GET');
    await tick();
    await b.close();
    expect(await p).toMatchObject({ ok: false, code: 'no-network' });
    expect(calls[0].signal.aborted).toBe(true);
    expect(await client.request(`${ORIGIN}/z`, 'GET')).toMatchObject({ ok: false, code: 'no-network' });
    // a fresh bridge starts with NO grants: the same URL is blocked until a new terminal consent
    const calls2: Call[] = [];
    const b2 = await createBridge({ token: TOKEN, assets: ASSETS, alive: 'ok', consent: { ask: async () => 'deny' as const },
      netTransport: (url, _m, o) => new Promise<TransportResult>((r) => { calls2.push({ url, signal: o.signal, settle: r }); }) });
    bridges.push(b2);
    const s2 = await upgrade(b2.port); sockets.push(s2);
    const c2 = createNetClient({ send: (f) => { s2.write(textFrame(f)); }, timeoutMs: 2000 });
    pump(s2, (t) => c2.onMessage(t));
    s2.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN }))); await tick();
    expect(await c2.request(`${ORIGIN}/x`, 'GET')).toMatchObject({ ok: false, code: 'blocked' });
    expect(calls2.length).toBe(0);
  });
  it('(d) firmware timeout: the client times out, and the response arriving afterwards is suppressed', async () => {
    const { client, calls } = await rig({ timeoutMs: 150 });
    const seen: unknown[] = [];
    void client.request(`${ORIGIN}/slow`, 'GET').then((r) => seen.push(r));
    await tick(300);
    expect(seen).toEqual([expect.objectContaining({ ok: false, code: 'timeout' })]);
    calls[0].settle(ok('too late'));
    await tick(100);
    expect(seen.length).toBe(1);
    expect(client.pending()).toBe(0);
  });
});

describe('start-up: no bridge and no grant means Simulated, loudly', () => {
  it('a fresh engine is simulated and refuses to be switched to real', () => {
    const e = new RadioEngine();
    expect(e.mode()).toBe('simulated');
    expect(() => e.setMode('real' as never)).toThrow(/simulated only/);
    expect(e.mode()).toBe('simulated');
    expect(() => new RadioEngine({}, { mode: 'real' as never })).toThrow(/simulated only/);
  });
});
