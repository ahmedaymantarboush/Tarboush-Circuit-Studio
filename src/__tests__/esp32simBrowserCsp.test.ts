// @vitest-environment node
// Real browser, production page CSP: activation must work without compiling wasm on the page. Skipped when Chrome is absent.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const sec = require_('../../desktop/security.cjs');
const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const engine = path.resolve('desktop/vendor/esp32sim/esp32sim.wasm');

// ESP32SIM_REQUIRED=1 (set by the gate): a missing Chrome or engine FAILS this file instead of skipping it. A developer's local run
// without them still skips.
const REQUIRED = process.env.ESP32SIM_REQUIRED === '1';
if (REQUIRED) {
  describe('engine-required precondition', () => {
    it('has headless Chrome and the installed engine (npm run esp32sim:fetch)', () => {
      expect(chrome, 'no Chrome found: the gate needs one to run the production-CSP activation test. Install Google Chrome or Chromium (see docs/LOCAL-CI.md).').toBeTruthy();
      expect(fs.existsSync(engine), `no installed engine at ${engine}: run: npm run esp32sim:fetch (needs a Rust toolchain: rustup and the wasm32-unknown-unknown target; then node scripts/xtensa-toolchain.mjs for the toolchain; see docs/LOCAL-CI.md)`).toBe(true);
    });
  });
}
describe.skipIf(!chrome || !fs.existsSync(engine))('activation under the production page CSP (headless Chrome)', () => {
  it('a valid engine activates, a bad one is refused, and the page itself cannot compile wasm', async () => {
    const { build } = await import('vite');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bcsp-'));
    const entry = path.join(out, 'entry.ts');
    fs.writeFileSync(entry, `
import { activateEsp32sim } from '${path.resolve('src/simulation/esp32sim/register').replace(/\\\\/g, '/')}';
import { WorkerSlots } from '${path.resolve('src/simulation/esp32sim/workerPool').replace(/\\\\/g, '/')}';
import { getEsp32simFactory, setEsp32simStatus, registerEsp32simFactory } from '${path.resolve('src/simulation/esp32sim/engineSelect').replace(/\\\\/g, '/')}';
const res: Record<string, unknown> = {};
async function run(label: string, url: string) {
  setEsp32simStatus({ installed: false }); registerEsp32simFactory(null);
  const wasm = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const api = { status: async () => ({ ok: true, data: { installed: true, accuracyLabel: 'generic-model' } }), engine: async () => ({ ok: true, data: { wasm } }) };
  res[label] = await activateEsp32sim({ api, slots: new WorkerSlots(), createPort: () => { throw new Error('no worker here'); }, createFallback: () => { throw new Error('unused'); } });
  res[label + 'Factory'] = getEsp32simFactory() !== null;
}
(async () => {
  try { new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); res.pageCompile = 'allowed'; } catch (e) { res.pageCompile = 'blocked'; }
  try { (0, eval)('1'); res.pageEval = 'allowed'; } catch { res.pageEval = 'blocked'; }
  await run('good', '/engine.wasm'); await run('bad', '/bad.wasm');
  document.body.setAttribute('data-result', JSON.stringify(res));
  document.title = 'done';
})();
`);
    await build({ // lib mode does not define process.env.NODE_ENV, and the React dev runtime in the import chain reads it: without this the page
    // dies with "process is not defined" before it ever requests the engine, and the test sees an empty DOM.
    configFile: false, logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' }, root: path.resolve('.'), build: { outDir: path.join(out, 'dist'), emptyOutDir: true, lib: { entry, formats: ['es'], fileName: 'bundle' }, minify: false } });
    const bundle = fs.readFileSync(path.join(out, 'dist', 'bundle.js'));
    const good = fs.readFileSync(engine);
    const badWasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
    const page = '<!doctype html><html><body><script type="module" src="/bundle.js"></script></body></html>';
    const server = http.createServer((req, res) => {
      for (const [k, v] of Object.entries(sec.securityHeadersFor(req.url))) res.setHeader(k, v as string);
      const t: Record<string, [string, Buffer | string]> = { '/': ['text/html', page], '/bundle.js': ['text/javascript', bundle], '/engine.wasm': ['application/wasm', good], '/bad.wasm': ['application/wasm', badWasm] };
      const hit = t[req.url ?? ''];
      if (!hit) { res.statusCode = 404; return res.end(); }
      res.setHeader('Content-Type', hit[0]); res.end(hit[1]);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const port = (server.address() as { port: number }).port;
      const dom = await new Promise<string>((res, rej) => execFile(chrome!, ['--headless=new', '--no-sandbox', '--disable-gpu', '--virtual-time-budget=8000', '--dump-dom', `http://127.0.0.1:${port}/`], { encoding: 'utf8', timeout: 60000 }, (e, out) => (e ? rej(e) : res(out)))); // async: the server lives in this process
      const m = dom.match(/data-result="([^"]*)"/);
      expect(m, dom.slice(0, 400)).not.toBeNull();
      const r = JSON.parse(m![1].replace(/&quot;/g, '"'));
      expect(r.pageCompile).toBe('blocked'); // proves the page CSP has no wasm-unsafe-eval
      expect(r.pageEval).toBe('blocked');
      expect(r.good).toBe('active'); expect(r.goodFactory).toBe(true);
      expect(r.bad).toBe('refused'); expect(r.badFactory).toBe(false);
    } finally { server.close(); fs.rmSync(out, { recursive: true, force: true }); }
  }, 120000);
});
