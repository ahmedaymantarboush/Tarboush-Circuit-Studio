// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const { startLocalServer } = require_('../../desktop/localServer.cjs');

let tmp = '';
let srv: { port: number; close: () => Promise<void> };
const get = (p: string, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${srv.port}${p}`, { headers });

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-'));
  fs.mkdirSync(path.join(tmp, 'web', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'web', 'index.html'), '<!doctype html><title>app</title>');
  fs.writeFileSync(path.join(tmp, 'web', 'assets', 'a.js'), 'console.log(1)');
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'outside the web root');
  srv = await startLocalServer({
    webRoot: path.join(tmp, 'web'),
    apiModulePath: path.resolve('server/api.mjs'),
    apiOptions: { root: tmp, projectsDir: path.join(tmp, 'Projects'), dataDir: path.join(tmp, '.studio') },
  });
});
afterAll(async () => {
  await srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('desktop local server (offline app + backend, same origin)', () => {
  it('serves the built web app with correct types', async () => {
    const index = await get('/');
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toContain('text/html');
    expect(await index.text()).toContain('<title>app</title>');
    const js = await get('/assets/a.js');
    expect(js.headers.get('content-type')).toContain('javascript');
    expect((await get('/nope.css')).status).toBe(404);
  });

  it('does not let requests escape the web root', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt']) {
      const r = await get(p);
      expect([403, 404], p).toContain(r.status);
      expect(await r.text()).not.toContain('outside the web root');
    }
  });

  it('exposes the studio backend on the same origin, guarded by the app header', async () => {
    expect((await get('/__studio/capabilities')).status).toBe(403);
    const ok = await get('/__studio/capabilities', { 'x-studio-request': '1' });
    expect(ok.status).toBe(200);
    expect((await ok.json()).backend).toBe(true);
    expect((await get('/__studio/projects', { 'x-studio-request': '1' })).status).toBe(200);
  });
});
