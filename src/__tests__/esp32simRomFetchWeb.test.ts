// @vitest-environment node
// The two in-app ROM download endpoints: the page names one of two fixed ROMs, reads progress with a GET, starts or resumes
// with a POST, and nothing else. The download itself is covered by esp32simRomFetch.test.ts; here a stub fetcher proves the
// endpoint contract (methods, fixed names, loopback and same-origin rules, and the shape the page reads).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createEsp32simWebApi } from '../../server/esp32simWeb.mjs';

let dir: string; let server: http.Server; let port: number;
const starts: string[] = [];
const stub = {
  state: (name: string) => ({ ok: true, name, phase: starts.length ? 'downloading' : 'absent', bytes: starts.length ? 512 : 0, total: 4930000 }),
  start: (name: string) => { starts.push(name); return { ok: true, name, phase: 'downloading', bytes: 0, total: 4930000 }; },
};

const req = (p: string, opts: { method?: string; headers?: Record<string, string>; host?: string } = {}) => new Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method: opts.method ?? 'GET', headers: { host: opts.host ?? `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
    const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString(), headers: res.headers }));
  });
  r.on('error', reject); r.end();
});

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-romweb-'));
  const api = createEsp32simWebApi({ engineDir: dir, romDir: path.join(dir, 'roms'), romPolicy: undefined, romFetch: stub });
  const bare = createEsp32simWebApi({ engineDir: dir, romDir: path.join(dir, 'roms'), romPolicy: undefined });
  server = http.createServer((q, s) => {
    if (String(q.url).startsWith('/__esp32sim/') && String(q.url).includes('-state') && q.headers['x-no-fetcher']) return bare(q, s, () => { s.statusCode = 200; s.end('next'); });
    return api(q, s, () => { s.statusCode = 200; s.end('next'); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('in-app ROM download endpoints', () => {
  it('reads progress with a GET and starts with a POST, for both fixed ROM names', async () => {
    const before = await req('/__esp32sim/rom-esp32s3-state');
    expect(before.status).toBe(200);
    expect(JSON.parse(before.body)).toMatchObject({ name: 'rom-esp32s3', phase: 'absent' });
    expect(before.headers['cache-control']).toBe('no-store');
    const start = await req('/__esp32sim/rom-esp32s3-fetch', { method: 'POST' });
    expect(start.status).toBe(202);
    expect(JSON.parse(start.body).phase).toBe('downloading');
    expect(starts).toEqual(['rom-esp32s3']);
    expect(JSON.parse((await req('/__esp32sim/rom-esp32s3-state')).body).bytes).toBe(512);
    expect((await req('/__esp32sim/rom-esp32-fetch', { method: 'POST' })).status).toBe(202);
    expect(starts).toEqual(['rom-esp32s3', 'rom-esp32']);
  });

  it('refuses the wrong method for each endpoint', async () => {
    expect((await req('/__esp32sim/rom-esp32s3-fetch')).status, 'a start must be a POST, so a prefetch cannot begin one').toBe(405);
    expect((await req('/__esp32sim/rom-esp32s3-state', { method: 'POST' })).status).toBe(405);
  });

  it('answers 404 when no downloader is configured, and for any name it does not know', async () => {
    expect((await req('/__esp32sim/rom-esp32s3-state', { headers: { 'x-no-fetcher': '1' } })).status).toBe(404);
    for (const p of ['/__esp32sim/rom-esp32c3-fetch', '/__esp32sim/rom-esp32s3-fetch?x=1', '/__esp32sim/rom-esp32s3']) {
      const r = await req(p, { method: 'POST' });
      expect(r.status, p).not.toBe(202);
    }
  });

  it('keeps the loopback and same-origin rules on the download endpoints', async () => {
    expect((await req('/__esp32sim/rom-esp32s3-fetch', { method: 'POST', host: 'evil.example' })).status).toBe(403);
    expect((await req('/__esp32sim/rom-esp32s3-fetch', { method: 'POST', headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await req('/__esp32sim/rom-esp32s3-fetch', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await req('/__esp32sim/rom-esp32s3-fetch', { method: 'POST', headers: { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' } })).status).toBe(202);
  });
});
