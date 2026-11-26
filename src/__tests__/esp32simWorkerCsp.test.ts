// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const sec = require_('../../desktop/security.cjs');
const { startLocalServer } = require_('../../desktop/localServer.cjs');
const csp = (h: Record<string, string>) => h['Content-Security-Policy'];
const directive = (c: string, name: string) => c.split(';').map((x) => x.trim()).find((x) => x.startsWith(name + ' ')) ?? '';

describe('worker CSP: only the exact bundled worker response may compile wasm', () => {
  it('the page CSP is unchanged: no wasm-unsafe-eval, no unsafe-eval', () => {
    const c = sec.buildCsp();
    expect(c).not.toMatch(/wasm-unsafe-eval|unsafe-eval/);
    expect(directive(c, 'script-src')).toBe("script-src 'self'");
    expect(csp(sec.securityHeaders())).toBe(c);
  });
  it('the worker response CSP adds wasm-unsafe-eval only, with no eval, no network and no blob script', () => {
    const c = sec.buildWorkerCsp();
    expect(directive(c, 'script-src')).toBe("script-src 'self' 'wasm-unsafe-eval'");
    expect(c).not.toContain("'unsafe-eval'");
    expect(directive(c, 'connect-src')).toBe("connect-src 'none'");
    expect(directive(c, 'default-src')).toBe("default-src 'none'");
    expect(c).not.toMatch(/blob:|https?:|\*|data:/);
    expect(directive(c, 'worker-src')).toBe("worker-src 'none'");
  });
  it('headers differ only for the exact canonical path', () => {
    const p = sec.ESP32SIM_WORKER_PATH;
    expect(p).toBe('/assets/esp32simWorker.js');
    expect(csp(sec.securityHeadersFor(p))).toBe(sec.buildWorkerCsp());
    for (const bad of [p + '?x=1', p + '#h', p + '/', '/' + p, '/assets/../assets/esp32simWorker.js', '/assets/esp32simWorker.JS', '/assets/esp32simWorker.js%00', '/assets/%65sp32simWorker.js', '/assets//esp32simWorker.js', '/assets/other.js', '/', '/index.html', '', undefined, null, 5])
      expect(csp(sec.securityHeadersFor(bad as never)), String(bad)).toBe(sec.buildCsp());
  });
  it('every other security header is the same on the worker response', () => {
    const a = { ...sec.securityHeaders() }; const b = { ...sec.securityHeadersFor(sec.ESP32SIM_WORKER_PATH) };
    delete a['Content-Security-Policy']; delete b['Content-Security-Policy'];
    expect(b).toEqual(a);
  });
});

describe('the loopback server applies the worker CSP to that one response', () => {
  let dir = ''; let srv: { port: number; close: () => Promise<void> };
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(dir, 'assets', 'esp32simWorker.js'), '//w');
    fs.writeFileSync(path.join(dir, 'assets', 'app.js'), '//a');
    const api = path.join(dir, 'api.mjs');
    fs.writeFileSync(api, 'export const createStudioApi = () => (req, res, next) => next();');
    srv = await startLocalServer({ webRoot: dir, apiModulePath: api, apiOptions: {} });
  });
  afterAll(async () => { await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const get = (p: string) => new Promise<{ status: number; csp: string }>((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: srv.port, path: p, method: 'GET' }, (x) => { x.resume(); res({ status: x.statusCode ?? 0, csp: String(x.headers['content-security-policy']) }); });
    r.on('error', rej); r.end();
  });
  it('canonical worker path gets the worker CSP', async () => { expect((await get('/assets/esp32simWorker.js')).csp).toBe(sec.buildWorkerCsp()); });
  it('query, alternate path, other assets and the page keep the page CSP', async () => {
    for (const p of ['/assets/esp32simWorker.js?v=1', '/assets/../assets/esp32simWorker.js', '/assets/app.js', '/index.html', '/']) {
      expect((await get(p)).csp, p).toBe(sec.buildCsp());
    }
  });
});

describe('production build emits the worker at the canonical path', () => {
  it('a real vite build of the worker entry writes exactly assets/esp32simWorker.js, one file, no wasm-unsafe text and no eval/Function use', async () => {
    const { build } = await import('vite');
    const cfg = (await import('../../vite.config')).esp32simWorkerBuild;
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wk-'));
    const entry = path.resolve('src/simulation/esp32sim/workerPort.ts');
    await build({ configFile: false, logLevel: 'silent', root: path.resolve('.'), base: './', worker: cfg, build: { outDir: out, emptyOutDir: true, lib: { entry, formats: ['es'], fileName: 'host' } } });
    const files = fs.readdirSync(path.join(out, 'assets'));
    expect(files).toEqual(['esp32simWorker.js']);
    const src = fs.readFileSync(path.join(out, 'assets', 'esp32simWorker.js'), 'utf8');
    expect(src).not.toMatch(/\beval\s*\(|new Function\s*\(|importScripts\s*\(|(?<![\w:])fetch\s*\(|XMLHttpRequest|WebSocket/);
    fs.rmSync(out, { recursive: true, force: true });
  }, 60000);
});
