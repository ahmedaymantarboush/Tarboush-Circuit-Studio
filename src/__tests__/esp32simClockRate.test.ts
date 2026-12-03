// @vitest-environment node
// The CPU clock the engine reports must be the clock the core runs at. Reference ticks (bus cycles, the unit every edge and
// every device timestamp is counted in) are a fixed 240 MHz. A classic core runs at a rate its clock registers set, so the two
// are different numbers: cpu_hz is the live CPU rate, ref_hz the constant reference rate, and
//     cpu_hz * (reference ticks per instruction) == ref_hz        (for a one-cycle-per-instruction mix)
// must hold on every chip, whatever the clock registers say. This is the invariant, not "cpu_hz equals some constant".
// Classic firmware timing was already right for the clock the core actually runs at (a CCOUNT delay of N is N / 40 MHz at the
// 40 MHz reset clock); what was wrong was that we reported 240 MHz for a core running at 40. T1 and T2 were red on classic
// before the split, T4 pins the S3 so it stays out of this change.
// Gated on the pinned engine and the fetched toolchain (ESP32SIM_REQUIRED=1 fails instead of skipping). Generic model, Linux.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildBlink } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const INSTALLED = path.resolve(__dirname, '../../desktop/vendor/esp32sim');
const D = process.env.ESP32SIM_DIR || (fs.existsSync(path.join(INSTALLED, 'esp32sim.wasm')) ? INSTALLED : undefined);
const jitPath = path.join(INSTALLED, 'jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const TOOLCHAIN = path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109', 'xtensa-esp-elf', 'bin', 'xtensa-esp32s3-elf-gcc');
const wasmRel = D ? ['web/wasm/esp32sim.wasm', 'esp32sim.wasm'].find((r) => fs.existsSync(path.join(D, r))) : undefined;
const romRel = D ? ['web/wasm/fw', 'roms'].map((r) => path.join(r, 'esp32_rev300_rom.elf')).find((r) => fs.existsSync(path.join(D, r))) : undefined;
const ok = !!D && !!wasmRel && !!romRel && fs.existsSync(jitPath) && fs.existsSync(TOOLCHAIN);
if (!ok) console.warn('[esp32simClockRate SKIPPED] needs the installed engine, the classic ROM and the toolchain');
if (!ok && process.env.ESP32SIM_REQUIRED === '1') {
  describe('engine-required precondition', () => {
    it('has the engine, the classic ROM and the toolchain', () => {
      expect(ok, 'esp32simClockRate cannot run. Run: npm run esp32sim:fetch (needs rustup and the wasm32-unknown-unknown target)   and   node scripts/xtensa-toolchain.mjs   (see docs/LOCAL-CI.md)').toBe(true);
    });
  });
}
const d = ok ? describe : describe.skip;
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
/** The fixed reference-tick rate of the engine's bus cycles. One named constant: nothing else in this file spells 240 MHz. */
const REF_HZ = 240_000_000;
const HALF = 200_000;
const PIN = 2;

async function engine(board: string, flashMb: number) {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd(wasmRel!), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer, p, n))); } } });
  w = instance.exports;
  return buildWasmEmulator(w, { board, flashMb, useJit: false }, logs);
}

/** The CPU rate the engine reports now. Today the only accessor is `hz`; the split adds a live `cpuHz()` that wins when present. */
const cpuHz = (emu: any): number => (typeof emu.cpuHz === 'function' ? emu.cpuHz() : emu.hz);
const refHz = (emu: any): number => (typeof emu.refHz === 'number' ? emu.refHz : REF_HZ);

/** Boot the blink on one chip, let it settle into its delay loop, and measure over a window of it. */
async function measure(chip: 'esp32s3' | 'esp32', pllSel?: number) {
  const built = buildBlink(chip, { outDir: fs.mkdtempSync('/tmp/clock-test-'), halfCycles: HALF, pin: PIN, ...(pllSel !== undefined ? { pllSel } : {}) });
  const edges: Array<{ cycle: number }> = [];
  let emu: any;
  if (chip === 'esp32s3') {
    emu = await engine('none', 4);
    emu.loadApp!(built.image); emu.observe(true); emu.boot!(true);
  } else {
    emu = await engine('esp32', 4);
    const flash = new Uint8Array(4 * 1024 * 1024).fill(0xff);
    flash.set(built.image, 0x1000);
    emu.loadMerged!(rd(romRel!), flash); emu.observe(true); emu.boot!(false);
  }
  for (let i = 0; i < 200 && edges.length < 3; i += 1) { emu.run(HALF * 2); edges.push(...emu.takeEvents()); }
  expect(edges.length).toBeGreaterThanOrEqual(3);
  const c0 = emu.cycles(); const i0 = emu.insns();
  for (let i = 0; i < 20; i += 1) { emu.run(HALF); edges.push(...emu.takeEvents()); }
  const ticksPerInsn = (emu.cycles() - c0) / (emu.insns() - i0);
  const gaps = edges.slice(1).map((e, i) => e.cycle - edges[i].cycle);
  const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return { emu, ticksPerInsn, gap };
}

d('the reported CPU clock is the clock the core runs at', () => {
  it('T1: cpu_hz * reference ticks per instruction equals the reference rate on the classic ESP32', async () => {
    const { emu, ticksPerInsn } = await measure('esp32');
    console.log(`[measured, Linux] classic: cpu_hz ${cpuHz(emu)}, ${ticksPerInsn.toFixed(4)} ticks per instruction, product ${(cpuHz(emu) * ticksPerInsn).toExponential(4)}`);
    expect((cpuHz(emu) * ticksPerInsn) / REF_HZ).toBeGreaterThan(0.99);
    expect((cpuHz(emu) * ticksPerInsn) / REF_HZ).toBeLessThan(1.01);
  }, 60_000);

  it('T2: a CCOUNT delay of N takes N / cpu_hz of emulated time (reference ticks / ref_hz) on the classic ESP32', async () => {
    const { emu, gap } = await measure('esp32');
    const emulatedS = gap / refHz(emu);
    const expectedS = HALF / cpuHz(emu);
    console.log(`[measured, Linux] classic: ${HALF}-ccount delay took ${(emulatedS * 1e3).toFixed(6)} ms emulated, ${(expectedS * 1e3).toFixed(6)} ms expected at the reported ${cpuHz(emu)} Hz`);
    expect(emulatedS / expectedS).toBeGreaterThan(0.99);
    expect(emulatedS / expectedS).toBeLessThan(1.01);
  }, 60_000);

  it('T4: the ESP32-S3 keeps its own 1:1 pricing and the same invariant already holds there', async () => {
    const { emu, ticksPerInsn, gap } = await measure('esp32s3');
    console.log(`[measured, Linux] S3: cpu_hz ${cpuHz(emu)}, ${ticksPerInsn.toFixed(4)} ticks per instruction, gap ${gap.toFixed(1)}`);
    expect(cpuHz(emu)).toBe(REF_HZ);
    expect(ticksPerInsn).toBeGreaterThan(0.99);
    expect(ticksPerInsn).toBeLessThan(1.01);
    expect(gap / HALF).toBeGreaterThan(0.99);
    expect(gap / HALF).toBeLessThan(1.01);
  }, 60_000);
});

d('the live clock follows the clock registers, and ticks keep their meaning', () => {
  it('T3: a classic core is at 40 MHz out of reset and a PLL write moves cpu_hz, while ref ticks and ref_hz stay put', async () => {
    const base = await measure('esp32');
    expect(cpuHz(base.emu)).toBe(40_000_000);
    const rows: string[] = [];
    for (const [sel, mhz] of [[2, 240], [1, 160], [0, 80]] as const) {
      const m = await measure('esp32', sel);
      rows.push(`sel ${sel}: cpu_hz ${cpuHz(m.emu)}, ${m.ticksPerInsn.toFixed(4)} ticks/insn, gap ${m.gap.toFixed(0)}`);
      expect(cpuHz(m.emu)).toBe(mhz * 1_000_000);
      expect(refHz(m.emu)).toBe(REF_HZ); // the reference rate does not move with the clock
      expect((cpuHz(m.emu) * m.ticksPerInsn) / REF_HZ).toBeGreaterThan(0.99);
      expect((cpuHz(m.emu) * m.ticksPerInsn) / REF_HZ).toBeLessThan(1.01);
      const emulatedS = m.gap / refHz(m.emu); // seconds from ticks divide by ref_hz, never cpu_hz
      expect(emulatedS / (HALF / cpuHz(m.emu))).toBeGreaterThan(0.99);
      expect(emulatedS / (HALF / cpuHz(m.emu))).toBeLessThan(1.01);
    }
    console.log(`[measured, Linux] classic PLL writes: ${rows.join(' | ')}`);
  }, 120_000);

  // DOCUMENTED BEHAVIOUR. This models a SOFTWARE CPU reset (esp_restart): calling boot() again on the same engine instance keeps the
  // clock registers the firmware programmed (240 MHz stays 240; the first boot was 40 MHz). That is faithful: the RTC domain stays
  // powered across a software or task-watchdog CPU reset, and the IDF bootloader guards its clock init with
  // `esp_rom_get_reset_reason(0) != RESET_REASON_CPU0_SW || rtc_clk_apb_freq_get() < APB_CLK_FREQ` so a reset with the clock already
  // up leaves it alone. A POWER-ON reset (back to 40 MHz XTAL) is a different entry point this engine API does not model; if it is
  // wanted it is a new call that says which reset it is, not a change to boot().
  it('T6: a software CPU reset (boot() again on the same instance) keeps the programmed clock', async () => {
    const built = buildBlink('esp32', { outDir: fs.mkdtempSync('/tmp/clock-test-'), halfCycles: HALF, pin: PIN, pllSel: 2 });
    const emu: any = await engine('esp32', 4);
    const flash = new Uint8Array(4 * 1024 * 1024).fill(0xff);
    flash.set(built.image, 0x1000);
    emu.loadMerged!(rd(romRel!), flash); emu.observe(true); emu.boot!(false);
    const first = cpuHz(emu);
    emu.run(HALF * 2);
    expect(cpuHz(emu)).toBe(240_000_000); // the firmware programmed the PLL
    emu.boot!(false);
    const second = cpuHz(emu);
    console.log(`[measured, Linux] classic clock: first boot ${first} Hz, after the PLL write 240000000, after a second boot ${second}`);
    expect(first).toBe(40_000_000);
    expect(second).toBe(240_000_000); // software reset: the clock configuration survives
  }, 60_000);
});
