// @vitest-environment node
// Runs the probe fixture in headless Chrome twice: once under the app's real headers (restricted) and once with no headers (control).
// A restriction only counts when the API failed with the expected error AND a matching violation event fired AND the counted endpoint
// saw nothing. Timeouts and wrong error types are inconclusive and fail. Skipped without Chrome or the engine file.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
// ESP32SIM_DEST moves the install: engineRequiredRuntime.test.ts points it at an empty folder to prove this file goes red without the engine (the gate scrubs it, scripts/gate-env.mjs)
const engine = path.join(process.env.ESP32SIM_DEST || path.resolve('desktop/vendor/esp32sim'), 'esp32sim.wasm');

describeEngine('esp32simCspProbe', !!chrome && fs.existsSync(engine), 'headless Chrome and the installed engine (desktop/vendor/esp32sim/esp32sim.wasm)', 'Install Google Chrome or Chromium and run: npm run esp32sim:fetch (docs/LOCAL-CI.md)')('CSP probe under real production headers (headless Chrome)', () => {
  it('every restriction is proven blocked, every control works, and nothing reaches the counted endpoints', async () => {
    const { startProbe } = require_('../../scripts/csp-probe/serve.cjs');
    const { judge } = require_('../../scripts/csp-probe/judge.cjs');
    const p = await startProbe(engine);
    try {
      const run = async (mode: string) => {
        const child = execFile(chrome!, ['--headless=new', '--no-sandbox', '--disable-gpu', '--user-data-dir=' + fs.mkdtempSync('/tmp/cspprobe-'), `http://127.0.0.1:${p.port}/${mode}.html?denied=${p.deniedPort}`], () => {});
        const timer = new Promise<null>((r) => setTimeout(() => r(null), 60000));
        const r = await Promise.race([p.result(mode), timer]);
        child.kill();
        expect(r, `${mode} probe page did not report`).not.toBeNull();
        return r;
      };
      const restricted = await run('restricted');
      const control = await run('control');
      const lines: string[] = judge(restricted, control, p.counts());
      if (process.env.CSP_PROBE_VERBOSE) console.log(lines.join('\n'));
      expect(lines.filter((l) => l.startsWith('FAIL')), lines.join('\n')).toEqual([]);
      expect(lines.length).toBe(30);
    } finally { p.close(); }
  }, 180000);
  it('the judge treats a timeout, a wrong error type or a missing violation as FAIL, never as blocked', () => {
    const { judge } = require_('../../scripts/csp-probe/judge.cjs');
    const ok = { status: 'blocked' };
    const page = { wasm_compile: ok, eval: ok, new_function: ok };
    const good = { page, worker: { results: { engine_compile_instantiate: { status: 'allowed' }, eval: ok, new_function: ok, fetch_same_origin: ok, fetch_external: ok, xhr_external: ok, websocket: ok, nested_worker: ok, import_scripts_module_worker_api: { status: 'api-restricted' } } } };
    const ctl = { page: { wasm_compile: { status: 'allowed' }, eval: { status: 'allowed' }, new_function: { status: 'allowed' } }, worker: { results: Object.fromEntries(['eval', 'new_function', 'fetch_same_origin', 'fetch_external', 'xhr_external', 'websocket', 'nested_worker'].map((k) => [k, { status: 'allowed' }])) } };
    const counts = { 'same:/control/counted': 1, 'denied:/control/ext-fetch': 1, 'denied:/control/xhr': 1, 'denied-upgrade:/control/ws': 1 };
    expect(judge(good, ctl, counts).some((l: string) => l.startsWith('FAIL'))).toBe(false);
    const bad = JSON.parse(JSON.stringify(good)); bad.worker.results.websocket = { status: 'inconclusive', error: 'HungNoResult' };
    expect(judge(bad, ctl, counts).some((l: string) => l.startsWith('FAIL') && l.includes('websocket'))).toBe(true);
    expect(judge(good, ctl, { ...counts, 'denied-upgrade:/restricted/ws': 1 }).some((l: string) => l.startsWith('FAIL') && l.includes('WebSocket upgrade'))).toBe(true);
    expect(judge(good, { ...ctl, worker: { results: {} } }, counts).some((l: string) => l.startsWith('FAIL') && l.includes('control worker'))).toBe(true);
  });
});
