// @vitest-environment node
// What firmware reads as CCOUNT, and what a CCOUNT delay loop really costs. Measured on the engine, both chips, so
// anyone who changes the per-instruction charge has to change this test on purpose rather than discover it in a sketch.
// The classic prices its core at 40 MHz (six 240 MHz reference ticks per core cycle); the S3 prices it at 240 (one per
// cycle). A delay loop that spins on CCOUNT is therefore six times longer on the classic board, and that is correct for
// a core running at 40 MHz - what is wrong is only the 240 MHz the app is told. See docs/notes/classic-clock-rate.md.
// Gated on the pinned engine and the fetched toolchain; skips loudly without them. Linux only; Windows, macOS and real
// hardware UNVERIFIED.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { appImage, elfSegments, BLINK_CHIPS, toolchainBin } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR;
const WASM_REL = ['web/wasm/esp32sim.wasm', 'esp32sim.wasm'].find((r) => !!D && fs.existsSync(path.join(D, r))) ?? 'web/wasm/esp32sim.wasm';
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const REPO = path.resolve(__dirname, '../..');
const ok = !!D && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
if (!ok) console.warn('[ccountRate SKIPPED] needs the pinned engine and the fetched toolchain');
const d = ok ? describe : describe.skip;
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const PROBE = path.join(REPO, 'firmware/timing/ccount-probe.c');

async function engine(board: string, flashMb: number) {
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const { createJitHost } = await import(jitPath);
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd(WASM_REL), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  return buildWasmEmulator(w, { board, flashMb, useJit: true }, logs);
}

function build(chip: 'esp32' | 'esp32s3', target: number) {
  const c = BLINK_CHIPS[chip];
  const bin = path.join(toolchainBin(CACHE), `${c.prefix}gcc`);
  const out = fs.mkdtempSync('/tmp/ccount-');
  const elf = path.join(out, 'probe.elf');
  execFileSync(bin, ['-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', '-Os', '-Wall', '-Werror', '-mlongcalls', '-mtext-section-literals', `-T${path.join(REPO, 'firmware/blink', c.linker)}`, ...c.defines.map((x) => `-D${x}`), `-DTARGET=${target}u`, '-o', elf, path.join(REPO, 'firmware/blink/start.S'), PROBE], { stdio: 'pipe', timeout: 60_000 });
  const { entry, segments } = elfSegments(fs.readFileSync(elf));
  return appImage({ entry, segments, chipId: c.chipId });
}

/** Boot the probe for `target` ccounts and return the reference cycles elapsed when GPIO2 went high. */
async function runLoop(chip: 'esp32' | 'esp32s3', target: number): Promise<number> {
  if (chip === 'esp32') {
    const emu = await engine('esp32', 4);
    const flash = new Uint8Array(4 * 1024 * 1024).fill(0xff); flash.set(build(chip, target), 0x1000);
    emu.loadMerged!(rd('web/wasm/fw/esp32_rev300_rom.elf'), flash); emu.observe!(true); emu.boot!(false);
    for (let i = 0; i < 4000; i += 1) { emu.run(5_000); if (emu.gpioState!(2)?.out) return emu.cycles(); }
    return 0;
  }
  const emu = await engine('none', 8);
  emu.loadApp!(build(chip, target)); emu.observe!(true); emu.boot!(true);
  for (let i = 0; i < 4000; i += 1) { emu.run(5_000); if (emu.gpioState!(2)?.out) return emu.cycles(); }
  return 0;
}

d('a CCOUNT delay loop', () => {
  it('costs six reference cycles per ccount on classic and one on the S3, differenced over two targets', async () => {
    const a = await runLoop('esp32', 240_000), b = await runLoop('esp32', 480_000);
    const s = await runLoop('esp32s3', 240_000), t = await runLoop('esp32s3', 480_000);
    expect(a, 'the classic probe reached its end marker').toBeGreaterThan(0);
    expect(s, 'the S3 probe reached its end marker').toBeGreaterThan(0);
    const classicSlope = (b - a) / 240_000, s3Slope = (t - s) / 240_000;
    expect(classicSlope, 'classic: the core is priced at 40 MHz, so six reference ticks per ccount').toBeCloseTo(6, 1);
    expect(s3Slope, 'S3: one reference tick per ccount').toBeCloseTo(1, 1);
    expect(classicSlope / s3Slope, 'the ratio is what a sketch sees as a six times longer delay').toBeCloseTo(6, 1);
    console.log(`[measured, Linux] CCOUNT: classic ${classicSlope.toFixed(4)} reference cycles per ccount (240,000-ccount loop = ${(a / 240e6 * 1000).toFixed(3)} ms emulated, boot included); S3 ${s3Slope.toFixed(4)} (${(s / 240e6 * 1000).toFixed(3)} ms); ratio ${(classicSlope / s3Slope).toFixed(2)}`);
  }, 120_000);
});
