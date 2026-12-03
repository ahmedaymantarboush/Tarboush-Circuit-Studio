// @vitest-environment node
// A load or store the bus cannot serve is said out loud and STOPS the board. Measured, not assumed: the probe stores to
// 0x3C000000 with no MMU entry mapping it (unmapped on this board), and the run must stop with a line naming that exact
// address. The negative control is the same probe with the entry programmed: a legal store must produce no line at all,
// because a line that fires on everything would pass the first test and tell the user nothing.
// Gated on the pinned engine (with the fault ABI patch) and the fetched toolchain; skips loudly without them. Generic model.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { appImage, elfSegments, BLINK_CHIPS, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { checkFault, faultLine, faultReason, type EngineFault } from '../simulation/esp32sim/faultReport';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const REPO = path.resolve(__dirname, '../..');
// The fault ABI is patch 0002: an engine built without it reports nothing, so this test SKIPS LOUDLY there rather than
// passing on a module that cannot answer.
const hasFaultAbi = (() => {
  try {
    const bytes = fs.readFileSync(path.join(D ?? '', 'web/wasm/esp32sim.wasm'));
    const mod = new WebAssembly.Module(bytes as unknown as BufferSource);
    return WebAssembly.Module.exports(mod).some((e) => e.name === 'esp32sim_take_fault');
  } catch { return false; }
})();
const ok = !!D && hasFaultAbi && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
if (!ok) console.warn('[unmappedFault SKIPPED] needs the pinned engine built with patch 0002 (esp32sim_take_fault) and the fetched toolchain');
const d = ok ? describe : describe.skip;
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const WINDOW = 0x3c000000;

describe('the fault line', () => {
  it('names the exact address and the cause, and says the board stopped', () => {
    const f: EngineFault = { addr: WINDOW, write: true, cause: 1 };
    const line = faultLine(f);
    expect(line).toContain('0x3c000000');
    expect(line).toContain('wrote to');
    expect(line).toContain(faultReason(1));
    expect(line).toMatch(/the board stopped/);
    expect(faultLine({ addr: 0x10, write: false, cause: 2 })).toContain('read from');
    expect(faultLine({ addr: 0x10, write: false, cause: 3 })).toContain(faultReason(3));
  });
  it('refuses a cause the engine does not define instead of wording it', () => {
    expect(checkFault({ addr: 0x1000, write: true, cause: 0 })).toBeNull();
    expect(checkFault({ addr: 0x1000, write: true, cause: 4 })).toBeNull();
    expect(checkFault({ addr: 0x1000, write: 'yes', cause: 1 })).toBeNull();
    expect(checkFault({ addr: -1, write: true, cause: 1 })).toBeNull();
    expect(checkFault(null)).toBeNull();
    expect(checkFault({ addr: 0x1000, write: true, cause: 1 })).toEqual({ addr: 0x1000, write: true, cause: 1 });
  });
});

function buildProbe(mapped: boolean) {
  const bin = path.join(toolchainBin(CACHE), 'xtensa-esp32s3-elf-');
  const out = fs.mkdtempSync('/tmp/unmapped-probe-');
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

/** The probe through the same runner the worker drives: boot, step until it faults or the budget runs out. */
async function run(mapped: boolean) {
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const { createJitHost } = await import(jitPath);
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const emu = buildWasmEmulator(w, { board: 'none', flashMb: 8, psramMb: 8, useJit: false }, logs);
  emu.loadApp!(buildProbe(mapped));
  emu.observe!(true);
  emu.boot!(true);
  const runner = new Esp32Runner({ emu, boardId: 'probe', outputPins: [2, 4] });
  let fault: EngineFault | null = null;
  for (let i = 0; i < 20 && !fault; i += 1) { runner.step(10); fault = runner.takeFault(); }
  const after = emu.cycles();
  runner.step(10); // a faulted board runs no further cycles
  return { fault, after, later: emu.cycles(), store: emu.gpioState!(4)!, state: emu.gpioState!(2)! };
}

d('an unmapped access', () => {
  it('stops the board and names the address and the cause', async () => {
    const r = await run(false);
    expect(r.fault, 'the fault is reported').not.toBeNull();
    expect(r.fault!.addr).toBe(WINDOW);
    expect(r.fault!.write).toBe(true);
    expect(r.fault!.cause).toBe(1);
    expect(faultLine(r.fault!)).toContain('0x3c000000');
    expect(r.store.out, 'the store did not return').toBe(false);
    expect(r.later, 'a faulted board runs no further cycles').toBe(r.after);
    console.log(`[measured, Linux] S3 store to 0x${WINDOW.toString(16)} with no MMU entry: ${faultLine(r.fault!).trim()} (cycles stop at ${r.after})`);
  }, 60_000);

  it('says nothing when the store is legal, which is the control that matters', async () => {
    const r = await run(true);
    expect(r.fault, 'a mapped store produces no line').toBeNull();
    expect(r.store.out, 'the store returned').toBe(true);
    expect(r.later, 'a board with no fault keeps running').toBeGreaterThan(r.after);
    console.log(`[measured, Linux] S3 store to 0x${WINDOW.toString(16)} with the MMU entry programmed: no fault line, store returned, board kept running`);
  }, 60_000);
});
