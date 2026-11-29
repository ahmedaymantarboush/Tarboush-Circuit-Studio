// @vitest-environment node
// Real Wi-Fi mode, slice 2/3 hardening from the QA2 threat-model pass (nothing here enables Real mode):
//  1) the bridge's HTTP 200 responses carry a CSP and nosniff,
//  2) a failure reason is stripped of control characters (a TLS error can embed peer-controlled certificate names),
//  3) the WebSocket upgrade requires Upgrade: websocket and a Connection list containing "upgrade".
import { describe, expect, it, afterEach } from 'vitest';
import * as http from 'node:http';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createBridge, ASSET_SECURITY_HEADERS } from '../bridge/bridge';
import { requestOnce, safeReason } from '../bridge/transport';
import type { OriginGrant } from '../simulation/realmode/netPolicy';

const TOKEN = 't'.repeat(32);
let bridge: Awaited<ReturnType<typeof createBridge>> | null = null;
const start = async () => { bridge = await createBridge({ token: TOKEN, assets: new Map([['/a.js', 'x']]), alive: 'ok', consent: { ask: async () => 'deny' as const } }); return bridge; };
afterEach(async () => { await bridge?.close(); bridge = null; });

function get(port: number, path: string): Promise<{ status: number; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => { res.resume(); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers })); });
    req.on('error', reject); req.end();
  });
}

function upgrade(port: number, extra: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1');
    const h = { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), 'Sec-WebSocket-Version': '13', ...extra };
    s.on('connect', () => s.write(['GET /ws HTTP/1.1', ...Object.entries(h).map(([k, v]) => `${k}: ${v}`), '', ''].join('\r\n')));
    let buf = '';
    s.on('data', (d) => { buf += d.toString('latin1'); const m = /^HTTP\/1\.1 (\d+)/.exec(buf); if (m && buf.includes('\r\n\r\n')) { s.destroy(); resolve(Number(m[1])); } });
    s.on('close', () => resolve(0)); s.on('error', reject);
  });
}

describe('asset response headers', () => {
  it('every 200 carries the CSP and nosniff, the 404 stays plain', async () => {
    const b = await start();
    for (const p of ['/a.js', '/alive']) {
      const r = await get(b.port, p);
      expect(r.status, p).toBe(200);
      expect(r.headers['content-security-policy'], p).toBe("default-src 'self'; frame-ancestors 'none'");
      expect(r.headers['x-content-type-options'], p).toBe('nosniff');
    }
    expect(ASSET_SECURITY_HEADERS['content-security-policy']).toContain("frame-ancestors 'none'");
    expect((await get(b.port, '/nope')).status).toBe(404);
  });
});

describe('failure reasons are sanitized', () => {
  it('safeReason strips C0, DEL, C1, line separators and bidi controls, and caps the length', () => {
    const dirty = 'bad\x00name\x1b[31m\x7f\u0085\u2028\u202eevil\u2066x\ufeff' + 'y'.repeat(300);
    const out = safeReason(dirty);
    // eslint-disable-next-line no-control-regex
    expect(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066\ufeff]/.test(out)).toBe(false);
    expect(out.length).toBe(120);
    expect(out.startsWith('bad?name?[31m')).toBe(true);
    expect(safeReason('plain reason 123')).toBe('plain reason 123');
    expect(safeReason(undefined)).toBe('failed');
    expect(safeReason({ toString: () => 'x' })).toBe('failed');
  });
  it('a TLS failure whose message embeds control characters reaches the caller cleaned', async () => {
    const grants: OriginGrant[] = [{ origin: { scheme: 'https', host: 'a.example.com', port: 443 }, methods: new Set(['GET'] as const) }];
    const r = await requestOnce('https://a.example.com/x', 'GET', {
      grants, resolve: async () => ['93.184.216.34'],
      dial: async () => { throw new Error("Hostname/IP does not match certificate's altnames: Host: a.example.com. is not in the cert's altnames: DNS:evil\r\n\x1b[2Jfake notice\u202e"); },
    });
    expect(r).toMatchObject({ ok: false, code: 'tls' });
    const reason = (r as { reason: string }).reason;
    expect(reason).toContain('altnames');
    // eslint-disable-next-line no-control-regex
    expect(/[\u0000-\u001f\u007f-\u009f\u202e]/.test(reason)).toBe(false);
  });
});

describe('upgrade handshake headers', () => {
  it('accepts a real handshake, refuses a missing or wrong Upgrade and a Connection without upgrade (Node answers some of these as a plain 404 request)', async () => {
    const b = await start();
    expect(await upgrade(b.port, { Connection: 'Upgrade', Upgrade: 'websocket' })).toBe(101);
    expect(await upgrade(b.port, { Connection: 'keep-alive, Upgrade', Upgrade: 'WebSocket' })).toBe(101);
    expect([400, 404]).toContain(await upgrade(b.port, { Connection: 'Upgrade' }));
    expect(await upgrade(b.port, { Connection: 'Upgrade', Upgrade: 'h2c' })).toBe(400);
    expect([400, 404]).toContain(await upgrade(b.port, { Connection: 'keep-alive', Upgrade: 'websocket' }));
    expect([400, 404]).toContain(await upgrade(b.port, { Upgrade: 'websocket', Connection: 'notupgrade' }));
  });
});
