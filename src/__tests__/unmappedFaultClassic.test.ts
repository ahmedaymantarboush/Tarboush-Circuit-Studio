// @vitest-environment node
// The classic ESP32 must surface an unmapped access the way the S3 does: one line naming the address and the cause, and the
// board STOPS - not a line and then a reset. Measured: the probe drives GPIO2 (proof main ran), makes a legal write, then
// stores to 0x20000000, which nothing on this chip answers. A board that halted keeps its pin high; a board that let the
// ROM exception handler run resets and loses it, which is what happened before the halt rule existed.
// Gated on the pinned engine and the fetched toolchain; skips loudly without them. Linux only; Windows, macOS and real
// hardware UNVERIFIED.
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { appImage, elfSegments, BLINK_CHIPS, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { faultLine, type EngineFault } from '../simulation/esp32sim/faultReport';

const D = process.env.ESP32SIM_DIR;
const WASM_REL = ['web/wasm/esp32sim.wasm', 'esp32sim.wasm'].find((r) => !!D && fs.existsSync(path.join(D, r))) ?? 'web/wasm/esp32sim.wasm';
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const REPO = path.resolve(__dirname, '../..');
const ok = !!D && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
const d = describeEngine('unmappedFaultClassic', ok, 'the pinned engine checkout in ESP32SIM_DIR, desktop/vendor/esp32sim/jit.mjs and the fetched Xtensa toolchain in XTENSA_CACHE_DIR', 'Run: npm run esp32sim:fetch and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const BAD = 0x20000000; // in no classic window: IROM/DROM/DRAM, the three RTC windows, the peripherals and flash are elsewhere

function buildProbe(faultAddr?: number) {
  const bin = path.join(toolchainBin(CACHE), 'xtensa-esp32-elf-');
  const out = fs.mkdtempSync('/tmp/fault-probe-classic-');
  const elf = path.join(out, 'probe.elf');
  execFileSync(`${bin}gcc`, ['-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror', '-mlongcalls', '-mtext-section-literals', `-T${path.join(REPO, 'firmware/blink/blink-esp32.ld')}`, ...(faultAddr === undefined ? [] : [`-DPROBE_FAULT=0x${faultAddr.toString(16)}u`]), '-o', elf, path.join(REPO, 'firmware/blink/start.S'), path.join(REPO, 'firmware/timing/fault-probe.c')], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  return appImage({ entry, segments, chipId: BLINK_CHIPS.esp32.chipId });
}

async function run(faultAddr?: number, useJit = false) {
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const { createJitHost } = await import(jitPath);
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd(WASM_REL), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const emu = buildWasmEmulator(w, { board: 'esp32', flashMb: 4, useJit }, logs);
  const flash = new Uint8Array(4 * 1024 * 1024).fill(0xff); flash.set(buildProbe(faultAddr), 0x1000);
  emu.loadMerged!(rd('web/wasm/fw/esp32_rev300_rom.elf'), flash); emu.observe!(true); emu.boot!(false);
  const runner = new Esp32Runner({ emu, boardId: 'probe', outputPins: [2] });
  let fault: EngineFault | null = null; let threw = '';
  for (let i = 0; i < 60 && !fault && !threw; i += 1) {
    try { runner.step(10); } catch (e) { threw = String((e as Error).message).slice(0, 100); }
    fault = runner.takeFault();
  }
  const after = emu.cycles(); const pin = emu.gpioState!(2); const pin4 = emu.gpioState!(4);
  if (!fault && !threw) { try { runner.step(10); } catch (e) { threw = String((e as Error).message).slice(0, 100); } }
  return { fault, after, later: emu.cycles(), pin, pin4, threw };
}

const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
/** The cargo artifact of the engine checkout: the build the halt rule lives in. */
const FRESH = D ? path.join(D, 'target/wasm32-unknown-unknown/release/esp32sim_wasm.wasm') : '';

d('an unmapped access on the classic ESP32', () => {
  // A stale wasm made an earlier run of this probe meaningless. So the test installs the fresh cargo artifact itself and
  // proves it did: the sha256 of what it copied must equal the sha256 of what the engine will load. No artifact, or a
  // mismatch, fails here, loudly, before any engine run is read as evidence.
  beforeAll(() => {
    expect(fs.existsSync(FRESH), `no fresh build at ${FRESH}: build the engine (cargo build --release --target wasm32-unknown-unknown -p esp32sim-wasm) with the repo patches applied`).toBe(true);
    const dest = path.join(D!, WASM_REL);
    fs.copyFileSync(FRESH, dest);
    expect(sha(dest), 'the wasm the engine loads is the cargo artifact just built').toBe(sha(FRESH));
  });

  it('the control: main ran and drove GPIO2, and a legal write produced no fault', async () => {
    const r = await run(undefined);
    expect(r.pin?.out, 'GPIO2 was driven high, so main ran to the end of the probe').toBe(true);
    expect(r.fault, 'a legal write produces no line').toBeNull();
    console.log(`[measured, Linux] classic control: GPIO2 ${r.pin?.out}, fault ${JSON.stringify(r.fault)}, cycles ${r.after}`);
  }, 60_000);

  it('probe with a legal address through the same -D path: the image still runs', async () => {
    const r = await run(0x3ffb0000);
    console.log(`[diag legal-D] pin=${JSON.stringify(r.pin)} fault=${JSON.stringify(r.fault)} threw=${JSON.stringify(r.threw)} cycles=${r.after}`);
    expect(r.pin?.out, 'the -D build boots and reaches the pin').toBe(true);
  }, 60_000);

  // The fault store runs once, so it is interpreted in both modes: a hot JIT-compiled loop that faults is UNPROVEN here
  // (h_raise_mem in jit/mod.rs, build() in block.rs and the S3 pie.rs are not converted to the halt).
  for (const useJit of [false, true]) {
    it(`stops the board, names the address and the cause, and does not reset (useJit ${useJit})`, async () => {
      const r = await run(BAD, useJit);
      console.log(`[diag] jit=${useJit} fault=${JSON.stringify(r.fault)} gpio2=${r.pin?.out} gpio4=${r.pin4?.out} threw=${JSON.stringify(r.threw)} cycles=${r.after}->${r.later}`);
      expect(r.fault, 'the fault is reported on the classic chip too').not.toBeNull();
      expect(r.fault!.addr).toBe(BAD);
      expect(r.fault!.write).toBe(true);
      expect(r.fault!.cause, 'no window answers: unmapped').toBe(1);
      expect(faultLine(r.fault!)).toContain('0x20000000');
      expect(r.pin?.out, 'the board halted where it faulted: a reset would have cleared GPIO2').toBe(true);
      expect(r.pin4?.out, 'the faulting store did not return').not.toBe(true);
      expect(r.later, 'a faulted board runs no further cycles').toBe(r.after);
      console.log(`[measured, Linux] classic store to 0x${BAD.toString(16)}: ${faultLine(r.fault!).trim()} | GPIO2 still high: ${r.pin?.out} | cycles stop at ${r.after}`);
    }, 60_000);
  }

  // A window that exists but refuses the store is cause 2 (prohibited), not 1. Without this a store_miss that always said
  // "unmapped" would pass the test above.
  for (const [name, addr] of [['IROM', 0x40000000], ['DROM', 0x3f400000]] as const) {
    it(`a store into ${name} (0x${addr.toString(16)}) is cause 2, and also stops the board`, async () => {
      const r = await run(addr);
      console.log(`[diag] ${name} fault=${JSON.stringify(r.fault)} gpio2=${r.pin?.out} gpio4=${r.pin4?.out} cycles=${r.after}->${r.later}`);
      expect(r.fault).not.toBeNull();
      expect(r.fault!.addr).toBe(addr);
      expect(r.fault!.write).toBe(true);
      expect(r.fault!.cause, 'a window exists but refuses the store: prohibited').toBe(2);
      expect(r.pin?.out).toBe(true);
      expect(r.later).toBe(r.after);
    }, 60_000);
  }
});
