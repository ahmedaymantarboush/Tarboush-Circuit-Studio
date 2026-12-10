import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createEsp32simWebApi } from '../../server/esp32simWeb.mjs';
import { createWebBridge } from '../simulation/esp32sim/webBridge';

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
let dir: string; let server: http.Server; let port: number;
const wasm = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 9, 9]);
const jit = Buffer.from('export const x = 1;\n');

const req = (p: string, opts: { method?: string; headers?: Record<string, string>; host?: string } = {}) => new Promise<{ status: number; body: Buffer; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method: opts.method ?? 'GET', headers: { host: opts.host ?? `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
    const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), headers: res.headers }));
  });
  r.on('error', reject); r.end();
});

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-web-'));
  fs.writeFileSync(path.join(dir, 'esp32sim.wasm'), wasm); fs.writeFileSync(path.join(dir, 'jit.mjs'), jit);
  fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify({ commit: 'abc', license: 'MIT', files: { 'esp32sim.wasm': sha(wasm), 'jit.mjs': sha(jit) } }));
  const api = createEsp32simWebApi({ engineDir: dir, romDir: path.join(dir, 'roms'), romPolicy: undefined });
  server = http.createServer((q, s) => api(q, s, () => { s.statusCode = 200; s.end('next'); }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('esp32sim web bridge (loopback only)', () => {
  it('serves status and the verified engine bytes with no-store and nosniff', async () => {
    const s = await req('/__esp32sim/status');
    expect(JSON.parse(s.body.toString())).toMatchObject({ installed: true, commit: 'abc', license: 'MIT' });
    expect(s.headers['cache-control']).toBe('no-store'); expect(s.headers['x-content-type-options']).toBe('nosniff');
    const e = await req('/__esp32sim/engine');
    expect(e.status).toBe(200); expect(e.body.equals(wasm)).toBe(true);
  });
  it('passes other paths on and refuses odd names, queries, methods', async () => {
    expect((await req('/other')).body.toString()).toBe('next');
    for (const p of ['/__esp32sim/', '/__esp32sim/..%2Fx', '/__esp32sim/engine?x=1', '/__esp32sim/a/b', '/__esp32sim/jit.mjs', '/__esp32sim/install']) expect((await req(p)).status, p).toBe(404);
    expect((await req('/__esp32sim/engine', { method: 'POST' })).status).toBe(405);
  });
  it('refuses a non-loopback Host, a foreign Origin and a cross-site fetch', async () => {
    expect((await req('/__esp32sim/engine', { host: 'evil.example' })).status).toBe(403);
    expect((await req('/__esp32sim/engine', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await req('/__esp32sim/engine', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await req('/__esp32sim/engine', { headers: { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' } })).status).toBe(200);
  });
  it('serves nothing when the engine file changed after install, and a missing ROM is 404', async () => {
    expect((await req('/__esp32sim/rom-esp32s3')).status).toBe(404);
    fs.writeFileSync(path.join(dir, 'esp32sim.wasm'), Buffer.from('tampered'));
    expect((await req('/__esp32sim/engine')).status).toBe(404);
    expect(JSON.parse((await req('/__esp32sim/status')).body.toString())).toEqual({ installed: false });
    fs.writeFileSync(path.join(dir, 'esp32sim.wasm'), wasm);
  });
});

describe('browser side bridge', () => {
  const ok = (body: unknown) => async () => ({ ok: true, json: async () => body, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
  it('exists only on a loopback http page', () => {
    expect(createWebBridge({ protocol: 'http:', hostname: 'localhost' }, ok({}))).toBeDefined();
    expect(createWebBridge({ protocol: 'https:', hostname: 'example.com' }, ok({}))).toBeUndefined();
    expect(createWebBridge({ protocol: 'http:', hostname: '192.168.1.5' }, ok({}))).toBeUndefined();
    expect(createWebBridge({ protocol: 'file:', hostname: '' }, ok({}))).toBeUndefined();
    expect(createWebBridge(undefined, ok({}))).toBeUndefined();
  });
  it('maps replies to the desktop bridge shape and fails closed', async () => {
    const b = createWebBridge({ protocol: 'http:', hostname: '127.0.0.1' }, ok({ installed: true }))!;
    expect(await b.status()).toEqual({ ok: true, data: { installed: true } });
    expect(((await b.engine()) as { data: { wasm: Uint8Array } }).data.wasm).toEqual(new Uint8Array([1, 2, 3]));
    const bad = createWebBridge({ protocol: 'http:', hostname: 'localhost' }, async () => { throw new Error('x'); })!;
    expect(((await bad.engine()) as { ok: boolean }).ok).toBe(false);
    expect(((await bad.romS3!()) as { ok: boolean }).ok).toBe(false);
  });
});

import { isLoopbackRequest, isEngineStoragePath } from '../../server/esp32simWeb.mjs';
import { pickBridge } from '../simulation/esp32sim/webBridge';
import type { IncomingMessage } from 'node:http';

const fake = (addr: string | undefined, headers: Record<string, string>) => ({ socket: { remoteAddress: addr }, headers }) as unknown as IncomingMessage;
describe('loopback guard, unit', () => {
  it('checks the socket address', () => {
    expect(isLoopbackRequest(fake('192.168.1.5', { host: 'localhost:5173' }))).toBe(false);
    expect(isLoopbackRequest(fake(undefined, { host: 'localhost:5173' }))).toBe(false);
    expect(isLoopbackRequest(fake('::ffff:127.0.0.1', { host: 'localhost:5173' }))).toBe(true);
    expect(isLoopbackRequest(fake('::1', { host: '[::1]:5173' }))).toBe(true);
  });
  it('anchors the Host', () => {
    for (const h of ['localhost.evil.example', '127.0.0.1.evil.example', '0.0.0.0', '0.0.0.0:5173', 'evil.example/localhost', 'localhostx', 'localhost:99999x', '']) expect(isLoopbackRequest(fake('127.0.0.1', { host: h })), h).toBe(false);
    for (const h of ['localhost', 'LOCALHOST:5173', '127.0.0.1:80']) expect(isLoopbackRequest(fake('127.0.0.1', { host: h })), h).toBe(true);
  });
  it('compares Origin to the Host exactly and needs same-origin Sec-Fetch-Site when sent', () => {
    expect(isLoopbackRequest(fake('127.0.0.1', { host: 'localhost:5173', origin: 'http://localhost:5173' }))).toBe(true);
    expect(isLoopbackRequest(fake('127.0.0.1', { host: 'localhost:5173', origin: 'http://localhost:5174' }))).toBe(false);
    expect(isLoopbackRequest(fake('127.0.0.1', { host: 'localhost:5173', origin: 'null' }))).toBe(false);
    expect(isLoopbackRequest(fake('127.0.0.1', { host: 'localhost:5173', 'sec-fetch-site': 'same-site' }))).toBe(false);
    expect(isLoopbackRequest(fake('127.0.0.1', { host: 'localhost:5173', 'sec-fetch-site': 'none' }))).toBe(false);
  });
});

describe('endpoint names and headers', () => {
  it('refuses prototype names, a trailing dot or slash, and sets Cross-Origin-Resource-Policy', async () => {
    for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'engine.', 'engine/', 'Engine', 'rom-esp32s3x', 'rom-esp32s']) expect((await req(`/__esp32sim/${n}`)).status, n).toBe(404);
    const ok = await req('/__esp32sim/status');
    expect(ok.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(ok.headers['content-type']).toContain('application/json');
    expect((await req('/__esp32sim/engine')).headers['content-type']).toBe('application/wasm');
  });
});

describe('storage path matcher', () => {
  it('matches every spelling of the engine and ROM folders and not unrelated paths', () => {
    for (const p of ['/desktop/vendor/esp32sim/roms/x.elf', '/desktop/vendor/esp32sim/install.json', '/desktop%2Fvendor/esp32sim/a', '/desktop/%76endor/esp32sim/a', '/desktop/%2576endor/esp32sim/a', '/desktop\\vendor\\esp32sim\\a', '/a/../desktop/vendor/esp32sim/a', '/desktop//vendor/esp32sim/a', '/Desktop/Vendor/ESP32SIM/a', '/@fs/tmp/x/desktop/vendor/esp32sim/a', '/vendor/esp32sim/a', '/.cache/esp32sim-src/a', '/engines/esp32sim/pin.json', '/desktop/vendor/esp32sim/a?raw', '/desktop/vendor/esp32sim/a?import&url', '/%', '/desktop/vendor/%zz', '/a%00b']) expect(isEngineStoragePath(p), p).toBe(true);
    for (const p of ['/', '/src/App.tsx', '/vendor/other/a', '/desktop-notes', '/engines-list', '/__esp32sim/status']) expect(isEngineStoragePath(p), p).toBe(false);
  });
});

describe('startup bridge choice', () => {
  const desk = { status: async () => ({ ok: true }), engine: async () => ({ ok: true }) };
  const f = (async () => ({ ok: true, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) })) as never;
  it('prefers the desktop bridge, then the loopback web bridge, then the assets the page was served with', () => {
    expect(pickBridge({ tarboushDesktop: { esp32sim: desk }, location: { protocol: 'http:', hostname: 'localhost' }, fetch: f })).toBe(desk);
    const w = pickBridge({ location: { protocol: 'http:', hostname: 'localhost' }, fetch: f });
    expect(w).toBeDefined(); expect(w).not.toBe(desk);
    // A page served from anywhere else gets the engine and ROMs published beside it rather than nothing. With no fetch there
    // is no page to read, and that is the only case left with no bridge.
    const served = pickBridge({ location: { protocol: 'https:', hostname: 'example.com' }, fetch: f });
    expect(served).toBeDefined(); expect(served).not.toBe(desk); expect(served).not.toBe(w);
    expect(pickBridge({ location: { protocol: 'https:', hostname: 'example.com' } })).toBeUndefined();
  });

  it('a loopback page asks the dev endpoint, never the published assets', async () => {
    // Swapping the order to `served ?? loopback` left every other case green, because they only assert that a bridge exists.
    // This one records what the chosen bridge actually requests.
    const seen: string[] = [];
    const rec = (async (u: string) => { seen.push(u); return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }; }) as never;
    const b = pickBridge({ location: { protocol: 'http:', hostname: 'localhost' }, fetch: rec })!;
    await b.status();
    expect(seen[0]).toBe('/__esp32sim/status');
    expect(seen).not.toContain('/esp32sim/manifest.json');
  });
});

describe('browser fetch details', () => {
  it('allows https on loopback, sends no-store without credentials, and treats a non-ok reply as failure', async () => {
    const calls: Array<[string, unknown]> = [];
    const mk = (okFlag: boolean) => (async (u: string, init?: unknown) => { calls.push([u, init]); return { ok: okFlag, json: async () => ({ installed: true }), arrayBuffer: async () => new Uint8Array([7]).buffer }; }) as never;
    expect(createWebBridge({ protocol: 'https:', hostname: 'localhost' }, mk(true))).toBeDefined();
    const b = createWebBridge({ protocol: 'http:', hostname: 'localhost' }, mk(false))!;
    expect(await b.status()).toEqual({ ok: false });
    expect(((await b.engine()) as { ok: boolean }).ok).toBe(false);
    expect(((await b.romClassic!()) as { ok: boolean }).ok).toBe(false);
    expect(calls[0]).toEqual(['/__esp32sim/status', { cache: 'no-store', credentials: 'omit' }]);
    expect(calls.map((c) => c[0])).toEqual(['/__esp32sim/status', '/__esp32sim/engine', '/__esp32sim/rom-esp32']);
  });
});
