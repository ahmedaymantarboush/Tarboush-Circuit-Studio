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
