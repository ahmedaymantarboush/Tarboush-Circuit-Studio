// @vitest-environment node
// A load or store the bus cannot serve is said out loud and STOPS the board. Measured, not assumed: the probe stores to
// 0x3C000000 with no MMU entry mapping it (unmapped on this board), and the run must stop with a line naming that exact
// address. The negative control is the same probe with the entry programmed: a legal store must produce no line at all,
// because a line that fires on everything would pass the first test and tell the user nothing.
// Gated on the pinned engine (with the fault ABI patch) and the fetched toolchain; skips loudly without them. Generic model.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { appImage, elfSegments, BLINK_CHIPS, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { FAULT_CAUSES, checkFault, faultLine, faultReason, faultStops, type EngineFault } from '../simulation/esp32sim/faultReport';

const INSTALLED = path.resolve(__dirname, '../../desktop/vendor/esp32sim');
// ESP32SIM_DIR wins; otherwise the engine that npm run esp32sim:fetch installed, so the gate needs no extra setting.
const D = process.env.ESP32SIM_DIR || (fs.existsSync(path.join(INSTALLED, 'esp32sim.wasm')) ? INSTALLED : undefined);
// ESP32SIM_DIR may be the engine SOURCE checkout (wasm at web/wasm/) or the INSTALLED engine that npm run esp32sim:fetch
// writes (wasm at the root). Both layouts are read; pointing at the install must not skip the probe silently.
const WASM_REL = ['web/wasm/esp32sim.wasm', 'esp32sim.wasm'].find((r) => !!D && fs.existsSync(path.join(D, r))) ?? 'web/wasm/esp32sim.wasm';
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const REPO = path.resolve(__dirname, '../..');
// The fault ABI is patch 0002: an engine built without it reports nothing, so this test SKIPS LOUDLY there rather than
// passing on a module that cannot answer.
const hasFaultAbi = (() => {
  try {
    const bytes = fs.readFileSync(path.join(D ?? '', WASM_REL));
    const mod = new WebAssembly.Module(bytes as unknown as BufferSource);
    return WebAssembly.Module.exports(mod).some((e) => e.name === 'esp32sim_take_fault');
  } catch { return false; }
})();
const ok = !!D && hasFaultAbi && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
const d = describeEngine('unmappedFault', ok, 'the pinned engine built with patch 0002 (esp32sim_take_fault) in ESP32SIM_DIR, desktop/vendor/esp32sim/jit.mjs and the fetched Xtensa toolchain', 'Run: npm run esp32sim:fetch and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const WINDOW = 0x3c000000;

describe('every cause the engine can report has a reason, and a line that says what happened to the board', () => {
  // Enumerates FAULT_CAUSES itself, so a cause added there without wording fails here. Not a hand-kept list.
  for (const cause of FAULT_CAUSES) {
    it(`cause ${cause}`, () => {
      const r = faultReason(cause);
      expect(typeof r === 'string' && r.length > 20, 'a cause with no wording').toBe(true);
      const line = faultLine({ addr: 0x1234, write: false, cause });
      expect(line).toContain(r);
      expect(line).toContain(faultStops(cause) ? 'the board stopped' : 'the board is still running');
      expect(checkFault({ addr: 1, write: false, cause })).not.toBeNull();
    });
  }
  it('the reasons are all different, and a cause the engine does not define is refused', () => {
    expect(new Set(FAULT_CAUSES.map((c) => faultReason(c))).size).toBe(FAULT_CAUSES.length);
    expect(checkFault({ addr: 1, write: false, cause: Math.max(...FAULT_CAUSES) + 1 })).toBeNull();
    expect(checkFault({ addr: 1, write: false, cause: 0 })).toBeNull();
  });
  it('the PSRAM causes say the 0xff is the model\'s answer, and cause 5 names a PSRAM offset', () => {
    expect(faultReason(4)).toMatch(/model's answer and not a measurement/);
    expect(faultReason(5)).toMatch(/model's answer and not a measurement/);
    expect(faultLine({ addr: 0x200000, write: true, cause: 5 })).toContain('PSRAM write at offset 0x00200000');
    expect(faultReason(7)).toMatch(/model's answer and not a measurement/);
    // Slice 2 (engine patch 0010): cause 6 is ONE notice per run, for the first CPU access through a PSRAM cache window when no SPI1
    // command ever reached the PSRAM chip select. Its address is the PSRAM byte offset, not a command word, and it is said in full.
    const l6 = faultLine({ addr: 0x1040, write: false, cause: 6 });
    expect(l6).toContain('PSRAM window access (read) at offset 0x00001040');
    expect(l6).toContain(faultReason(6));
    expect(l6).toContain('the board is still running');
    expect(l6, 'no command word: the address is an offset').not.toMatch(/PSRAM command/);
    expect(faultLine({ addr: 0x20, write: true, cause: 6 })).toContain('PSRAM window access (write) at offset 0x00000020');
    expect(faultReason(6)).toMatch(/before any SPI1 command reached the PSRAM/);
    expect(faultReason(6)).toMatch(/esp_psram_init/);
    expect(faultReason(6)).toMatch(/the model answers anyway/);
    expect(faultReason(6)).toMatch(/not known/);
    expect(faultReason(6), 'a statement about the driver, not about silicon').not.toMatch(/silicon (does|refuses|ignores)/);
    expect(faultLine({ addr: 0x9f9f, write: false, cause: 4 }, { brief: true }), 'cause 4 is never shortened').toContain(faultReason(4));
    expect(faultStops(6)).toBe(false);
    expect(faultStops(7)).toBe(false);
    expect(faultStops(4) && faultStops(5)).toBe(true);
  });
});

describe('the fault line', () => {
  it('names the exact address and the cause, and says the board stopped', () => {
    const f: EngineFault = { addr: 0x2000_0000, write: true, cause: 1 };
    const line = faultLine(f);
    expect(line).toContain('0x20000000');
    expect(line).not.toContain('cache');
    expect(line).toContain('wrote to');
    expect(line).toContain(faultReason(1));
    expect(line).toMatch(/the board stopped/);
    expect(faultLine({ addr: 0x10, write: false, cause: 2 })).toContain('read from');
    expect(faultLine({ addr: 0x10, write: false, cause: 3 })).toContain(faultReason(3));
  });
  it('names an unmapped access inside a cache window as a cache error, and only there', () => {
    const w = faultLine({ addr: WINDOW, write: true, cause: 1 });
    expect(w).toContain('0x3c000000');
    expect(w).toMatch(/cache error/);
    expect(w).toMatch(/cache MMU has no usable page/);
    expect(w).toMatch(/the board stopped/);
    expect(faultLine({ addr: 0x4200_0000, write: false, cause: 1 })).toMatch(/cache error/);
    expect(faultLine({ addr: 0x3dff_fffc, write: false, cause: 1 })).toMatch(/cache error/);
    // the top address of each window is inside it
    expect(faultLine({ addr: 0x3dff_ffff, write: false, cause: 1 })).toMatch(/cache error/);
    expect(faultLine({ addr: 0x43ff_ffff, write: false, cause: 1 })).toMatch(/cache error/);
    // the edges and every other cause keep the plain wording
    expect(faultLine({ addr: 0x3be0_0000, write: false, cause: 1 })).not.toMatch(/cache/);
    expect(faultLine({ addr: 0x3e00_0000, write: false, cause: 1 })).not.toMatch(/cache/);
    expect(faultLine({ addr: 0x4400_0000, write: false, cause: 1 })).not.toMatch(/cache/);
    expect(faultLine({ addr: WINDOW, write: true, cause: 2 })).not.toMatch(/cache/);
    expect(faultLine({ addr: WINDOW, write: true, cause: 3 })).not.toMatch(/cache/);
  });
  it('refuses a cause the engine does not define instead of wording it', () => {
    expect(checkFault({ addr: 0x1000, write: true, cause: 0 })).toBeNull();
    expect(checkFault({ addr: 0x1000, write: true, cause: 9 })).toBeNull();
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
  const { instance } = await WebAssembly.instantiate(rd(WASM_REL), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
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
    expect(faultLine(r.fault!)).toMatch(/cache error/);
    expect(r.store.out, 'the store did not return').toBe(false);
    expect(r.later, 'a faulted board runs no further cycles').toBe(r.after);
    console.log(`[measured, Linux] S3 store to 0x${WINDOW.toString(16)} with no MMU entry: ${faultLine(r.fault!).trim()} (cycles stop at ${r.after})`);
  }, 60_000);

  it('says nothing when the store is legal, which is the control that matters', async () => {
    const r = await run(true);
    // This probe maps a PSRAM window and stores through it without any SPI1 command first, which is exactly what the slice 2 notice is
    // for: ONE non-stopping cause 6 at the PSRAM offset (0). The legal store itself still raises no stopping fault.
    expect(r.fault, 'a mapped store with no SPI1 init: only the one non-stopping window notice').toEqual({ addr: 0, write: true, cause: 6 });
    expect(faultStops(r.fault!.cause), 'the notice does not stop the board').toBe(false);
    expect(r.store.out, 'the store returned').toBe(true);
    expect(r.later, 'a board with no fault keeps running').toBeGreaterThan(r.after);
    console.log(`[measured, Linux] S3 store to 0x${WINDOW.toString(16)} with the MMU entry programmed and no SPI1 init: one non-stopping window notice, store returned, board kept running`);
  }, 60_000);
});
