// @vitest-environment node
// Runs the probe fixture in headless Chrome under the app's real headers, with controls. Skipped without Chrome or the engine.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const engine = path.resolve('desktop/vendor/esp32sim/esp32sim.wasm');

describe.skipIf(!chrome || !fs.existsSync(engine))('CSP probe under real production headers (headless Chrome)', () => {
  it('page and worker restrictions hold, controls succeed, nothing reaches the denied endpoint', async () => {
    const { startProbe } = require_('../../scripts/csp-probe/serve.cjs');
    const p = await startProbe(engine);
    try {
      const child = execFile(chrome!, ['--headless=new', '--no-sandbox', '--disable-gpu', '--user-data-dir=' + fs.mkdtempSync('/tmp/cspprobe-'), `http://127.0.0.1:${p.port}/?denied=${p.deniedPort}`], () => {});
      const timer = new Promise<null>((r) => setTimeout(() => r(null), 60000));
      const r = await Promise.race([p.result, timer]); // the page posts its awaited results back to the probe server
      child.kill();
      expect(r, 'probe page did not report').not.toBeNull();
      // controls: the probe can see success
      expect(r.page.control_fetch_same_origin).toBe('allowed');
      expect(r.worker.results.control_wasm_tiny).toBe('allowed');
      // page: wasm, eval and Function blocked
      expect(r.page.wasm_compile).toMatch(/^blocked/); expect(r.page.eval).toMatch(/^blocked/); expect(r.page.new_function).toMatch(/^blocked/);
      // worker: real engine compiles and instantiates; eval/Function blocked
      const w = r.worker.results;
      expect(w.engine_compile_instantiate).toBe('allowed');
      expect(w.eval).toMatch(/^blocked/); expect(w.new_function).toMatch(/^blocked/);
      // worker network and nested workers blocked
      for (const k of ['fetch_same_origin', 'fetch_external', 'xhr_external', 'websocket', 'nested_worker']) expect(w[k], k).toMatch(/^rejected|^blocked/);
      expect(w.import_scripts_module_worker_api).toMatch(/^blocked:TypeError/); // API restriction of module workers, not a CSP result
      // CSP violations were recorded for the blocked network use, and nothing arrived at the denied endpoint
      expect(r.worker.violations.some((v: { directive: string }) => v.directive === 'connect-src')).toBe(true);
      expect(r.deniedHits).toBe(0);
    } finally { p.close(); }
  }, 120000);
});
