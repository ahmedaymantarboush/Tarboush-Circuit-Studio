// @vitest-environment node
// The real Vite dev AND preview servers, with a temp root that holds INVALID engine/ROM fixture bytes: the bridge must refuse
// them and no direct static spelling may hand the files out.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, preview, type PreviewServer, type ViteDevServer } from 'vite';
import { esp32simWebPlugin } from '../../server/esp32simWebPlugin.mjs';

const MARK = 'FIXTURE-INVALID-BYTES-DO-NOT-SERVE';
let root: string; let dev: ViteDevServer; let prev: PreviewServer; let devPort: number; let prevPort: number;
const get = (port: number, p: string, host?: string, headers: Record<string, string> = {}) => new Promise<{ status: number; body: string }>((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, headers: { host: host ?? `127.0.0.1:${port}`, ...headers } }, (res) => {
    const c: Buffer[] = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(c).toString('latin1') }));
  });
  r.on('error', reject); r.end();
});

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-stack-')));
  const eng = path.join(root, 'desktop', 'vendor', 'esp32sim');
  fs.mkdirSync(path.join(eng, 'roms'), { recursive: true });
  for (const f of ['esp32sim.wasm', 'jit.mjs', 'install.json', 'roms/esp32_rev300_rom.elf', 'roms/esp32s3_rev0_rom.elf', 'roms/roms.json']) fs.writeFileSync(path.join(eng, f), MARK);
  fs.mkdirSync(path.join(root, 'engines', 'esp32sim'), { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, '../../engines/esp32sim/pin.json'), path.join(root, 'engines', 'esp32sim', 'pin.json'));
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>x</title>');
  fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html><title>x</title>');
  const common = { root, configFile: false as const, logLevel: 'silent' as const, plugins: [esp32simWebPlugin(root)], optimizeDeps: { noDiscovery: true, include: [] } };
  dev = await createServer({ ...common, server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null } });
  await dev.listen(); devPort = (dev.httpServer!.address() as AddressInfo).port;
  prev = await preview({ ...common, preview: { host: '127.0.0.1', port: 0 } });
  prevPort = (prev.httpServer.address() as AddressInfo).port;
}, 60000);
afterAll(async () => { await dev?.close(); await new Promise<void>((r) => (prev ? prev.httpServer.close(() => r()) : r())); fs.rmSync(root, { recursive: true, force: true }); });

const direct = (abs: string) => [
  '/desktop/vendor/esp32sim/roms/esp32_rev300_rom.elf', '/desktop/vendor/esp32sim/roms/esp32s3_rev0_rom.elf', '/desktop/vendor/esp32sim/esp32sim.wasm',
  '/desktop/vendor/esp32sim/jit.mjs', '/desktop/vendor/esp32sim/install.json', '/desktop/vendor/esp32sim/roms/roms.json',
  '/desktop/vendor/esp32sim/roms/esp32_rev300_rom.elf?raw', '/desktop/vendor/esp32sim/jit.mjs?import', '/desktop/vendor/esp32sim/esp32sim.wasm?url',
  '/desktop/vendor/esp32sim/roms/esp32_rev300_rom.elf?import&url', '/desktop/%76endor/esp32sim/roms/esp32_rev300_rom.elf',
  '/desktop%2Fvendor%2Fesp32sim%2Froms%2Fesp32_rev300_rom.elf', '/desktop/%2576endor/esp32sim/jit.mjs', '/desktop//vendor//esp32sim/jit.mjs',
  '/src/../desktop/vendor/esp32sim/jit.mjs', '/desktop\\vendor\\esp32sim\\jit.mjs', '/DESKTOP/VENDOR/ESP32SIM/jit.mjs',
  `/@fs${abs}/desktop/vendor/esp32sim/roms/esp32_rev300_rom.elf`, `/@fs/${abs}/desktop/vendor/esp32sim/jit.mjs`,
  `/@fs${encodeURIComponent(abs)}/desktop/vendor/esp32sim/jit.mjs`, `/@fs${abs}/desktop/vendor/esp32sim/jit.mjs?raw`, '/engines/esp32sim/pin.json',
];

describe.each([['dev', () => devPort], ['preview', () => prevPort]] as const)('%s server', (_n, port) => {
  it('the bridge refuses invalid fixture bytes', async () => {
    for (const n of ['engine', 'rom-esp32', 'rom-esp32s3']) { const r = await get(port(), `/__esp32sim/${n}`); expect(r.status, n).toBe(404); expect(r.body).not.toContain(MARK); }
    expect(JSON.parse((await get(port(), '/__esp32sim/status')).body)).toEqual({ installed: false });
  });
  it('no direct static spelling serves the engine or ROM files', async () => {
    for (const p of direct(root)) { const r = await get(port(), p); expect(r.body, p).not.toContain(MARK); expect([403, 404], p).toContain(r.status); }
  });
  it('refuses a foreign Host or Origin and odd names', async () => {
    expect((await get(port(), '/__esp32sim/status', 'evil.example')).status).toBe(403);
    expect((await get(port(), '/__esp32sim/status', undefined, { origin: 'http://evil.example' })).status).toBe(403);
    for (const p of ['/__esp32sim/engine?x=1', '/__esp32sim/../engine', '/__esp32sim/%2e%2e/status', '/__esp32sim//engine']) expect((await get(port(), p)).status, p).toBe(404);
  });
});
