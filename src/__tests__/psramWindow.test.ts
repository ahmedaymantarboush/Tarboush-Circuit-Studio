// @vitest-environment node
// The S3 PSRAM window, measured rather than assumed: one MMU entry maps psram page 0 into the data-bus window, a word
// written through the window comes back, and the same probe with no mapping does NOT get its value back. Gated on the
// pinned engine and the fetched toolchain, and it skips loudly without them. Generic-model; Linux only.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { appImage, elfSegments, BLINK_CHIPS, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const REPO = path.resolve(__dirname, '../..');
const ok = !!D && fs.existsSync(path.join(D, 'web/wasm/esp32sim.wasm')) && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
const d = describeEngine('psramWindow', ok, 'the pinned engine checkout in ESP32SIM_DIR (web/wasm/esp32sim.wasm), desktop/vendor/esp32sim/jit.mjs and the fetched Xtensa toolchain in XTENSA_CACHE_DIR', 'Run: npm run esp32sim:fetch and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const PIN = 2;
const STORE_PIN = 4; // high once the store returned, so a trap on the store is visible

function buildProbe(mapped: boolean) {
  const bin = path.join(toolchainBin(CACHE), 'xtensa-esp32s3-elf-');
  const out = fs.mkdtempSync('/tmp/psram-probe-');
  const elf = path.join(out, 'probe.elf');
  execFileSync(`${bin}gcc`, [
    '-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror',
    '-mlongcalls', '-mtext-section-literals', `-T${path.join(REPO, 'firmware/blink/blink-s3.ld')}`, '-DBLINK_CHIP_S3',
    ...(mapped ? ['-DPROBE_MAP_MMU'] : []),
    '-o', elf, path.join(REPO, 'firmware/blink/start.S'), path.join(REPO, 'firmware/psram/psram-probe.c'),
  ], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  return appImage({ entry, segments, chipId: BLINK_CHIPS.esp32s3.chipId });
}

async function run(psramMb: number, mapped: boolean) {
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const { createJitHost } = await import(jitPath);
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const emu = buildWasmEmulator(w, { board: 'none', flashMb: 8, psramMb, useJit: false }, logs);
  emu.loadApp!(buildProbe(mapped));
  emu.observe!(true);
  emu.boot!(true);
  let stopped = '';
  for (let i = 0; i < 20 && !stopped; i += 1) {
    try { emu.run(100_000); } catch (e) { stopped = e instanceof Error ? e.message : String(e); }
  }
  return { state: emu.gpioState!(PIN)!, store: emu.gpioState!(STORE_PIN)!, stopped, logs: logs.join(' ') };
}

d('the S3 PSRAM window', () => {
  it('retains a word through the window once one MMU entry maps the page', async () => {
    const r = await run(8, true);
    expect(r.state.oe).toBe(true);
    expect(r.state.out).toBe(true);
    expect(r.store.out, 'the store to the mapped window returns').toBe(true);
    expect(r.stopped, 'the run does not stop').toBe('');
    console.log(`[measured, Linux] S3 with 8 MB PSRAM and MMU entry 0 = 0x8000: the store returned and the word written to 0x3C000000 read back (gpio2 high, gpio4 high)${r.stopped ? `; run stopped: ${r.stopped}` : ''}`);
  }, 60_000);

  it('does not answer without the mapping, which is the negative that matters', async () => {
    const r = await run(8, false);
    expect(r.state.oe).toBe(true);
    expect(r.state.out).toBe(false);
    expect(r.store.out, 'with no MMU entry the store itself does not return').toBe(false);
    // The store faults and the core takes the load/store exception, yet nothing turns it into a stop: that is the limit the
    // ledger row records, and this is what pins it.
    expect(r.stopped, 'a faulted store does not stop the run').toBe('');
    console.log(`[measured, Linux] S3 with 8 MB PSRAM and NO MMU entry: the store did not return and the word did not read back (gpio2 low, gpio4 low)${r.stopped ? `; run stopped: ${r.stopped}` : ''}`);
  }, 60_000);

  it('honours 2 MB as well, which is the size the plain DevKitC-1 card says it may have', async () => {
    const r = await run(2, true);
    expect(r.state.oe).toBe(true);
    expect(r.state.out).toBe(true);
    expect(r.store.out, 'the store to the mapped window returns').toBe(true);
    expect(r.stopped, 'the run does not stop').toBe('');
    console.log(`[measured, Linux] S3 with 2 MB PSRAM and MMU entry 0 = 0x8000: the store returned and the word read back (gpio2 high, gpio4 high)${r.stopped ? `; run stopped: ${r.stopped}` : ''}`);
  }, 60_000);

  it('has no PSRAM at all when the engine is created without it, mapped or not', async () => {
    const r = await run(0, true);
    expect(r.state.oe).toBe(true);
    expect(r.state.out).toBe(false);
    expect(r.store.out, 'with psramMb 0 the store does not return').toBe(false);
    expect(r.stopped, 'a faulted store does not stop the run').toBe('');
    console.log(`[measured, Linux] S3 with psramMb 0 and the same MMU entry: the store did not return and the word did not read back (gpio2 low, gpio4 low)${r.stopped ? `; run stopped: ${r.stopped}` : ''}`);
  }, 60_000);
});
