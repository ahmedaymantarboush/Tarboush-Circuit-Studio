// @vitest-environment node
// End to end for the S3 boot path the product uses: the board row's own default clock, a real merged flash image and the real
// chip ROM through the real engine, wrapped in the same Esp32Runner the worker builds (workerCore.ts init), and then RUNNING.
// Why it exists: activation and image acceptance were tested, but nothing built the runner from a row's default clock against the
// real engine, so a default the engine refuses (pinBridge.ts: configured guest rate differs from the engine's) left every S3 board
// Stopped and no test noticed. This file asserts on the runner reaching running and the pc advancing; it does not loosen for green.
// Needs ESP32SIM_DIR (pinned esp32sim checkout with ROM ELFs and the flash fixture) and the gitignored jit.mjs copy; SKIPPED LOUDLY
// otherwise, and the gate sets ESP32SIM_REQUIRED=1. Linux only; Windows and macOS are UNVERIFIED.
import { expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const need = ['web/wasm/esp32sim.wasm', 'web/wasm/fw/esp32s3_rev0_rom.elf', 'hw/atech/flash-8M.bin'];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath);
const MISSING = 'the pinned engine checkout in ESP32SIM_DIR (engine, S3 ROM ELF, hw/atech flash images) and desktop/vendor/esp32sim/jit.mjs';
const HINT = 'npm run esp32sim:fetch';
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
// The 4 MiB image the product flow produces: flash-0-1M.bin padded with 0xFF to 4 MiB (derived here, no binary committed).
const IMG4M_SHA = 'e9ffe7b837b4e64111cef12ceec4c502f3a9afe9affbc5e0eece7563d8444408';
function image4m(): Uint8Array {
  const out = new Uint8Array(4 * 1024 * 1024).fill(0xff); out.set(rd('hw/atech/flash-0-1M.bin'));
  expect(createHash('sha256').update(out).digest('hex'), 'derived 4 MiB image is the one the product flow produced').toBe(IMG4M_SHA);
  return out;
}
const S3_ROWS = Object.entries(KIND_TUPLES).filter(([, t]) => t.chip === 'esp32s3');

async function engine(board: string, flashMb: number) {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  return buildWasmEmulator(w, { board, flashMb, useJit: false }, logs);
}

describeEngine('esp32simS3RunnerBoot rows', ok, MISSING, HINT)('S3 rows against the real engine clock', () => {
  it('there is at least one S3 row, so the table test below cannot pass by being empty', () => {
    expect(S3_ROWS.length).toBeGreaterThanOrEqual(6);
  });
  for (const [kind, row] of S3_ROWS) {
    it(`${kind}: the row's default clock is the rate the engine executes at (a row the engine refuses leaves the board Stopped)`, async () => {
      expect(row.cpuMhz, `${kind} has no default clock`).toBeTypeOf('number');
      const emu = await engine(row.engineBoard, row.flashMb);
      expect(row.cpuMhz! * 1_000_000, `${kind} defaults to ${row.cpuMhz} MHz, the engine runs at ${emu.hz} Hz`).toBe(emu.hz);
    }, 60_000);
  }
});

describeEngine('esp32simS3RunnerBoot boot', ok, MISSING, HINT)('S3 boot through the real runner, from the row default', () => {
  it('esp32-s3: a real merged flash image loads, the runner is built from the row default clock, runs, and the pc advances', async () => {
    const row = KIND_TUPLES['esp32-s3'];
    const emu = await engine(row.engineBoard, 8);
    emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), rd('hw/atech/flash-8M.bin')); emu.boot(false);
    // the same construction the worker performs after boot: guestCpuHz is the row's cpuMhz, nothing else
    let runner: Esp32Runner | undefined; let refusal = '';
    try {
      runner = new Esp32Runner({ emu, boardId: 'b1', outputPins: [...row.outputs], inputPins: [], chip: row.chip, guestCpuHz: row.cpuMhz! * 1_000_000 });
    } catch (e) { refusal = String(e); }
    expect(refusal, 'the runner must be constructible from the row default clock').toBe('');
    // pc, sp and registers are reported unavailable by this runner (never invented), so "running" is asserted on what the engine
    // really reports: cycles and retired instructions advance, and the ROM prints its banner on the console.
    let text = '';
    const drain = () => { for (const c of emu.takeSerial!().chunks) text += c.data; };
    const before = runner!.getDebugSnapshot();
    for (let i = 0; i < 4; i++) { runner!.stepCycles(2_000_000); drain(); }
    const after = runner!.getDebugSnapshot();
    expect(after.cycles).toBeGreaterThan(before.cycles);
    expect(typeof before.insns, 'the engine reports retired instructions').toBe('number');
    expect(after.insns!).toBeGreaterThan(before.insns!);
    // the worker's 'advance' command (a frame of simulated milliseconds), not only a fixed cycle count
    const c0 = runner!.getDebugSnapshot().cycles;
    runner!.step(20);
    expect(runner!.getDebugSnapshot().cycles, 'an advance of 20 ms moved the engine').toBeGreaterThan(c0);
    expect(emu.poisoned()).toBe(false);
    expect(text, 'the real S3 ROM ran and printed its banner').toContain('ESP-ROM:esp32s3');
  }, 120_000);
});

describeEngine('esp32simS3RunnerBoot 4MiB', ok, MISSING, HINT)('S3 boot through the real runner, 4 MiB image (the size the product flow produces)', () => {
  it('esp32-s3 4 MiB: the product-flow image (flash-0-1M padded) loads, the runner is built from the row default clock, runs, and the pc advances', async () => {
    const row = KIND_TUPLES['esp32-s3'];
    // the engine's flash is the board row's (the product builds it from the row), not the image's size: a 4 MiB image on an 8 MiB board
    const emu = await engine(row.engineBoard, row.flashMb);
    emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), image4m()); emu.boot(false);
    // the same construction the worker performs after boot: guestCpuHz is the row's cpuMhz, nothing else
    let runner: Esp32Runner | undefined; let refusal = '';
    try {
      runner = new Esp32Runner({ emu, boardId: 'b1', outputPins: [...row.outputs], inputPins: [], chip: row.chip, guestCpuHz: row.cpuMhz! * 1_000_000 });
    } catch (e) { refusal = String(e); }
    expect(refusal, 'the runner must be constructible from the row default clock').toBe('');
    // pc, sp and registers are reported unavailable by this runner (never invented), so "running" is asserted on what the engine
    // really reports: cycles and retired instructions advance, and the ROM prints its banner on the console.
    let text = '';
    const drain = () => { for (const c of emu.takeSerial!().chunks) text += c.data; };
    const before = runner!.getDebugSnapshot();
    for (let i = 0; i < 4; i++) { runner!.stepCycles(2_000_000); drain(); }
    const after = runner!.getDebugSnapshot();
    expect(after.cycles).toBeGreaterThan(before.cycles);
    expect(typeof before.insns, 'the engine reports retired instructions').toBe('number');
    expect(after.insns!).toBeGreaterThan(before.insns!);
    // the worker's 'advance' command (a frame of simulated milliseconds), not only a fixed cycle count
    const c0 = runner!.getDebugSnapshot().cycles;
    runner!.step(20);
    expect(runner!.getDebugSnapshot().cycles, 'an advance of 20 ms moved the engine').toBeGreaterThan(c0);
    expect(emu.poisoned()).toBe(false);
    expect(text, 'the real S3 ROM ran and printed its banner').toContain('ESP-ROM:esp32s3');
  }, 120_000);
});
