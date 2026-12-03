// @vitest-environment node
// The register-level blink, compiled here by the fetched Xtensa toolchain and run on the real engine: the S3 boots the app
// directly, the classic ESP32 boots it from the mask ROM out of the bootloader slot. Nothing is committed prebuilt; the
// image is built in the test and its bytes are asserted. Generic-model; Linux only, Windows and macOS UNVERIFIED.
// Needs ESP32SIM_DIR (pinned engine + ROM ELF) and the installed toolchain (XTENSA_CACHE_DIR); otherwise SKIPPED LOUDLY.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildBlink, BLINK_CHIPS, elfSegments } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const TOOLCHAIN = path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109', 'xtensa-esp-elf', 'bin', 'xtensa-esp32s3-elf-gcc');
const need = ['web/wasm/esp32sim.wasm', 'web/wasm/fw/esp32s3_rev0_rom.elf', 'web/wasm/fw/esp32_rev300_rom.elf'];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath) && fs.existsSync(TOOLCHAIN);
if (!ok) console.warn('[xtensaBlink SKIPPED] set ESP32SIM_DIR to the pinned engine checkout and XTENSA_CACHE_DIR to the fetched toolchain (scripts/xtensa-toolchain.mjs)');
const d = ok ? describe : describe.skip;
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const PIN = 2;
const HALF = 200_000;   // ccount ticks per half period in the test build; the committed firmware blinks at 1 Hz

async function engine(board: string, flashMb: number) {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  return { emu: buildWasmEmulator(w, { board, flashMb, useJit: false }, logs), logs };
}

/** Boot one chip's blink and return the pad edges plus the serial text the ROM/bootloader printed. */
async function runBlink(chip: 'esp32s3' | 'esp32', halfCycles: number) {
  const built = buildBlink(chip, { outDir: fs.mkdtempSync('/tmp/blink-test-'), halfCycles, pin: PIN });
  let serial = '';
  if (chip === 'esp32s3') {
    const { emu, logs } = await engine('none', 4);
    emu.loadApp!(built.image);
    emu.observe(true);
    emu.boot!(true);
    const edges = [] as Array<{ cycle: number; pin: number; level: boolean }>;
    for (let i = 0; i < 60 && edges.length < 5; i += 1) { emu.run(Math.max(HALF, halfCycles) * 2); edges.push(...emu.takeEvents()); }
    return { built, edges, state: emu.gpioState(PIN)!, serial: logs.join('') };
  }
  const { emu, logs } = await engine('esp32', 4);
  // The classic ROM loads the software bootloader at 0x1000 and jumps to its entry: our own image takes that slot, so no
  // IDF bootloader, partition table or SDK sits between the ROM and the blink.
  const flash = new Uint8Array(4 * 1024 * 1024).fill(0xff);
  flash.set(built.image, 0x1000);
  emu.loadMerged!(rd('web/wasm/fw/esp32_rev300_rom.elf'), flash);
  emu.observe(true);
  emu.boot!(false);
  const edges = [] as Array<{ cycle: number; pin: number; level: boolean }>;
  for (let i = 0; i < 200 && edges.length < 5; i += 1) {
    emu.run(Math.max(HALF, halfCycles) * 2);
    serial += emu.takeSerial!().chunks.map((c) => c.data).join('');
    edges.push(...emu.takeEvents());
  }
  return { built, edges, state: emu.gpioState(PIN)!, serial: serial || logs.join('') };
}

const intervals = (edges: Array<{ cycle: number }>) => edges.slice(1).map((e, i) => e.cycle - edges[i].cycle);

d('the register-level blink, compiled by the fetched toolchain and run on the engine', () => {
  it('the built image is an ESP app image whose entry is inside its own segment', () => {
    const b = buildBlink('esp32s3', { outDir: fs.mkdtempSync('/tmp/blink-test-'), pin: PIN });
    const elf = elfSegments(fs.readFileSync(b.elfPath));
    expect(b.image[0]).toBe(0xe9);
    expect(b.image[1]).toBe(elf.segments.length);
    expect(b.image.readUInt32LE(4)).toBe(elf.entry);
    expect(b.image.readUInt16LE(12)).toBe(BLINK_CHIPS.esp32s3.chipId);
    const seg = elf.segments[0];
    expect(elf.entry).toBeGreaterThanOrEqual(seg.addr);
    expect(elf.entry).toBeLessThan(seg.addr + seg.data.length);
    expect(b.toolchain).toContain('xtensa-esp-elf-16.2.0_20261109');
  });

  it('the S3 boots the app directly and toggles the pad at the requested period', async () => {
    const { edges, state, serial } = await runBlink('esp32s3', HALF);
    expect(serial).not.toMatch(/unknown board|failed/);
    expect(edges.length).toBeGreaterThanOrEqual(4);
    expect(new Set(edges.map((e) => e.pin))).toEqual(new Set([PIN]));
    for (let i = 1; i < edges.length; i += 1) expect(edges[i].level).toBe(!edges[i - 1].level);
    const gaps = intervals(edges);
    for (const g of gaps) expect(Math.abs(g - HALF) / HALF).toBeLessThan(0.02);
    expect(state.oe).toBe(true);
    expect(state.out).toBe(edges[edges.length - 1].level);
    console.log(`[measured, Linux] S3 blink: ${edges.length} edges, gaps ${gaps.join(',')} cycles for a ${HALF}-tick half period`);
  }, 60_000);

  it('the classic ESP32 boots it from the mask ROM and toggles the pad at a steady period', async () => {
    const { edges, state, serial } = await runBlink('esp32', HALF);
    expect(serial).toContain('entry 0x4008');            // the ROM loaded our image out of the bootloader slot
    expect(serial).not.toMatch(/csum err/);
    expect(edges.length).toBeGreaterThanOrEqual(4);
    expect(new Set(edges.map((e) => e.pin))).toEqual(new Set([PIN]));
    for (let i = 1; i < edges.length; i += 1) expect(edges[i].level).toBe(!edges[i - 1].level);
    const gaps = intervals(edges);
    const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    for (const g of gaps) expect(Math.abs(g - median) / median).toBeLessThan(0.02);
    expect(state.oe).toBe(true);
    expect(state.out).toBe(edges[edges.length - 1].level);
    console.log(`[measured, Linux] classic blink: ${edges.length} edges, gaps ${gaps.join(',')} cycles for a ${HALF}-tick half period`);
  }, 60_000);

  it('the period follows the requested half period: doubling it doubles the gap', async () => {
    const one = intervals((await runBlink('esp32s3', HALF)).edges);
    const two = intervals((await runBlink('esp32s3', HALF * 2)).edges);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(two) / avg(one)).toBeGreaterThan(1.98);
    expect(avg(two) / avg(one)).toBeLessThan(2.02);
    console.log(`[measured, Linux] S3 gap ${avg(one)} cycles at ${HALF} ticks, ${avg(two)} at ${HALF * 2}`);
  }, 60_000);
});
