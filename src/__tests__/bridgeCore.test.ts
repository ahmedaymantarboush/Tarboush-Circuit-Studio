// @vitest-environment node
// Real Wi-Fi mode, slice 2: bridge core transport. Plan docs/notes/real-mode-plan-2026-11-29.md rev 3,
// sections 1/4: loopback-only listener, fixed asset manifest, pre-upgrade bounds, Host/Origin checks,
// first-message token auth bound to origin + one connection, wire caps, permessage-deflate refused.
// These tests bind REAL sockets on 127.0.0.1 (Security asked for real bound HTTP/WebSocket negatives,
// not only fakes). Nothing here enables Real mode; the firmware hook still refuses 'real'.
import { describe, expect, it, afterEach } from 'vitest';
import * as http from 'node:http';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createBridge, BRIDGE_LIMITS } from '../bridge/bridge';

const TOKEN = 't'.repeat(32);
const ASSETS = new Map<string, string>([
  ['/', '<html>app</html>'],
  ['/index.html', '<html>app</html>'],
  ['/assets/app.js', 'console.log(1)'],
]);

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

/** Raw TCP upgrade request with full control over the headers (positive and negative cases). */
function rawUpgrade(port: number, headers: Record<string, string>, key = true): Promise<{ status: number; head: string; socket: net.Socket }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let buf = Buffer.alloc(0);
    const lines = [
      'GET /ws HTTP/1.1',
      ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
      ...(key ? [`Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}`] : []),
      'Sec-WebSocket-Version: 13',
      '', '',
    ];
    socket.on('connect', () => socket.write(lines.join('\r\n')));
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const head = buf.toString('latin1');
      const m = /^HTTP\/1\.1 (\d+)/.exec(head);
      if (m && head.includes('\r\n\r\n')) resolve({ status: Number(m[1]), head: head.slice(0, head.indexOf('\r\n\r\n')), socket });
    });
    socket.on('error', reject);
  });
}

/** Encode one client->server text frame (masked, per RFC 6455). */
function textFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
  else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 0x80 | 126; header.writeUInt16BE(payload.length, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

function wsConnect(port: number, origin: string): Promise<net.Socket> {
  return rawUpgrade(port, { Host: `127.0.0.1:${port}`, Origin: origin, Connection: 'Upgrade', Upgrade: 'websocket' })
    .then(({ status, socket }) => { if (status !== 101) throw new Error('upgrade status ' + status); return socket; });
}

const closed = (socket: net.Socket) => new Promise<void>((resolve) => { socket.on('close', () => resolve()); setTimeout(() => resolve(), 3000); });

let bridge: Awaited<ReturnType<typeof createBridge>> | null = null;
async function start(over: Record<string, unknown> = {}) {
  bridge = await createBridge({ token: TOKEN, assets: ASSETS, alive: 'ok', consent: { ask: async () => 'deny' as const }, ...over });
  return bridge;
}
afterEach(async () => { await bridge?.close(); bridge = null; });

describe('static assets (fixed manifest)', () => {
  it('serves exact manifest paths and a fixed alive string', async () => {
    const b = await start();
    expect((await httpGet(b.port, '/')).body).toBe('<html>app</html>');
    expect((await httpGet(b.port, '/assets/app.js')).body).toBe('console.log(1)');
    expect((await httpGet(b.port, '/alive')).body).toBe('ok');
  });
  it('404s traversal, encoded traversal, double-encoding and unknown paths', async () => {
    const b = await start();
    for (const p of ['/secret', '/..%2fx', '/%2e%2e/x', '/%252e%252e/x', '/assets/../bridge.ts', '//', '/index.html/'])
      expect((await httpGet(b.port, p)).status, p).toBe(404);
  });
  it('never puts the token in any asset or response', async () => {
    const b = await start();
    for (const p of ['/', '/index.html', '/assets/app.js', '/alive', '/nope'])
      expect((await httpGet(b.port, p)).body, p).not.toContain(TOKEN);
  });
});

describe('pre-upgrade bounds', () => {
  it('refuses connections past the pre-upgrade cap', async () => {
    const b = await start();
    const sockets: net.Socket[] = [];
    for (let i = 0; i < BRIDGE_LIMITS.maxPreUpgrade + 2; i++) sockets.push(net.connect(b.port, '127.0.0.1'));
    await new Promise((r) => setTimeout(r, 300));
    const destroyed = sockets.filter((s) => s.destroyed).length;
    expect(destroyed).toBeGreaterThanOrEqual(2);
    for (const s of sockets) s.destroy();
  });
  it('destroys a stalled connection that never finishes headers', async () => {
    const b = await start({ headerTimeoutMs: 120 });
    const s = net.connect(b.port, '127.0.0.1');
    s.on('connect', () => s.write('GET / HTTP/1.1\r\nHost: x')); // partial headers, never completed
    await closed(s);
    expect(s.destroyed).toBe(true);
  });
  it('rejects upgrade attempts with oversized headers', async () => {
    const b = await start();
    const { status, socket } = await rawUpgrade(b.port, { Host: `127.0.0.1:${b.port}`, Origin: `http://127.0.0.1:${b.port}`, Connection: 'Upgrade', Upgrade: 'websocket', 'X-Pad': 'x'.repeat(9000) });
    expect(status).not.toBe(101);
    socket.destroy();
  });
});

describe('upgrade Host/Origin checks', () => {
  it('accepts the exact served origin and host', async () => {
    const b = await start();
    const { status, socket } = await rawUpgrade(b.port, { Host: `127.0.0.1:${b.port}`, Origin: `http://127.0.0.1:${b.port}`, Connection: 'Upgrade', Upgrade: 'websocket' });
    expect(status).toBe(101);
    socket.destroy();
  });
  it('rejects a wrong Host, a foreign Origin, a null Origin and a missing key', async () => {
    const b = await start();
    const good = { Host: `127.0.0.1:${b.port}`, Origin: `http://127.0.0.1:${b.port}`, Connection: 'Upgrade', Upgrade: 'websocket' };
    for (const h of [{ ...good, Host: 'evil.com' }, { ...good, Origin: 'http://evil.com' }, { ...good, Origin: 'null' }]) {
      const { status, socket } = await rawUpgrade(b.port, h);
      expect(status, JSON.stringify(h)).toBe(403);
      socket.destroy();
    }
    const noKey = await rawUpgrade(b.port, good, false);
    expect(noKey.status).toBe(400);
    noKey.socket.destroy();
  });
});

describe('first-message token auth', () => {
  it('closes on a wrong token, on a non-auth first frame, and when no frame arrives in time', async () => {
    const b = await start({ authDeadlineMs: 150 });
    const s1 = await wsConnect(b.port, `http://127.0.0.1:${b.port}`);
    s1.write(textFrame(JSON.stringify({ type: 'auth', token: 'wrong' })));
    await closed(s1); expect(s1.destroyed).toBe(true);
    const s2 = await wsConnect(b.port, `http://127.0.0.1:${b.port}`);
    s2.write(textFrame(JSON.stringify({ type: 'hello' })));
    await closed(s2); expect(s2.destroyed).toBe(true);
    const s3 = await wsConnect(b.port, `http://127.0.0.1:${b.port}`); // sends nothing
    await closed(s3); expect(s3.destroyed).toBe(true);
  });
  it('authenticates the right token and binds it to that one connection', async () => {
    const b = await start();
    const s1 = await wsConnect(b.port, `http://127.0.0.1:${b.port}`);
    s1.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
    await new Promise((r) => setTimeout(r, 100));
    expect(s1.destroyed).toBe(false);
    const s2 = await wsConnect(b.port, `http://127.0.0.1:${b.port}`); // second connection, same token
    s2.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
    await closed(s2); expect(s2.destroyed).toBe(true);
    expect(s1.destroyed).toBe(false);
    s1.destroy();
  });
  it('bounds unauthenticated sockets', async () => {
    const b = await start({ authDeadlineMs: 30000 });
    const socks: net.Socket[] = [];
    let refused = 0;
    for (let i = 0; i < BRIDGE_LIMITS.maxUnauthed + 2; i++) {
      const { status, socket } = await rawUpgrade(b.port, { Host: `127.0.0.1:${b.port}`, Origin: `http://127.0.0.1:${b.port}`, Connection: 'Upgrade', Upgrade: 'websocket' });
      if (status === 101) socks.push(socket); else { refused++; socket.destroy(); }
    }
    expect(refused).toBe(2);
    for (const s of socks) s.destroy();
  });
});

describe('wire limits', () => {
  it('closes on a frame over 64 KiB', async () => {
    const b = await start();
    const s = await wsConnect(b.port, `http://127.0.0.1:${b.port}`);
    s.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
    await new Promise((r) => setTimeout(r, 50));
    const mask = crypto.randomBytes(4);
    const header = Buffer.alloc(10); // 64 KiB cap = 65536; 65537 needs the 64-bit length form
    header[0] = 0x81; header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(65537), 2);
    s.write(Buffer.concat([header, mask, Buffer.alloc(65537)]));
    await closed(s); expect(s.destroyed).toBe(true);
  });
  it('never negotiates permessage-deflate', async () => {
    const b = await start();
    const { status, head, socket } = await rawUpgrade(b.port, { Host: `127.0.0.1:${b.port}`, Origin: `http://127.0.0.1:${b.port}`, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Extensions': 'permessage-deflate; server_max_window_bits=10' });
    expect(status).toBe(101);
    expect(head.toLowerCase()).not.toContain('sec-websocket-extensions');
    socket.destroy();
  });
});
