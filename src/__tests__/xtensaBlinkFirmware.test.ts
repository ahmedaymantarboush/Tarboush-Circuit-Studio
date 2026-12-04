// @vitest-environment node
// The register-level blink, compiled here by the fetched Xtensa toolchain and run on the real engine: the S3 boots the app
// directly, the classic ESP32 boots it from the mask ROM out of the bootloader slot. Nothing is committed prebuilt; the
// image is built in the test and its bytes are asserted. Generic-model; Linux only, Windows and macOS UNVERIFIED.
// Needs ESP32SIM_DIR (pinned engine + ROM ELF) and the installed toolchain (XTENSA_CACHE_DIR); otherwise SKIPPED LOUDLY.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { buildBlink, BLINK_CHIPS, BLINK_PIN_ID, checkInstall, elfSegments, appImage } from '../../scripts/xtensa-blink.mjs';
import { PINS } from '../../scripts/xtensa-toolchain.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const TOOLCHAIN = path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109', 'xtensa-esp-elf', 'bin', 'xtensa-esp32s3-elf-gcc');
const need = ['web/wasm/esp32sim.wasm', 'web/wasm/fw/esp32s3_rev0_rom.elf', 'web/wasm/fw/esp32_rev300_rom.elf'];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath) && fs.existsSync(TOOLCHAIN);
const d = describeEngine('xtensaBlinkFirmware', ok, 'the pinned engine checkout in ESP32SIM_DIR (the engine and both ROM ELFs), desktop/vendor/esp32sim/jit.mjs and the fetched Xtensa toolchain in XTENSA_CACHE_DIR', 'Run: npm run esp32sim:fetch and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const PIN = 2;
const HALF = 200_000;   // ccount ticks per half period in the test build; the committed firmware is built for 1 Hz on the S3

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

  it('the S3 boots the same image through its mask ROM from flash 0x0, and the two paths agree', async () => {
    // The direct path is the engine's shortcut and skips the ROM. This runs the ROM the way silicon does: the image sits
    // at flash 0x0, the ROM parses it, loads its segment and jumps to its entry.
    const built = buildBlink('esp32s3', { outDir: fs.mkdtempSync('/tmp/blink-rom-'), halfCycles: HALF, pin: PIN });
    const { emu, logs } = await engine('none', 8);
    const flash = new Uint8Array(8 * 1024 * 1024).fill(0xff);
    flash.set(built.image, 0);
    emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), flash);
    emu.observe!(true);
    emu.boot!(false);
    const edges = [] as Array<{ cycle: number; pin: number; level: boolean }>;
    let serial = '';
    for (let i = 0; i < 60 && edges.length < 5; i += 1) {
      emu.run(HALF * 2);
      serial += emu.takeSerial!().chunks.map((c) => c.data).join('');
      edges.push(...emu.takeEvents!());
    }
    expect(`${serial}${logs.join('')}`).toContain('entry 0x4037');   // the ROM found our image and jumped to its entry
    const romGaps = intervals(edges);
    const directGaps = intervals((await runBlink('esp32s3', HALF)).edges);
    expect(romGaps.length).toBeGreaterThanOrEqual(4);
    expect(romGaps.slice(0, 4)).toEqual(directGaps.slice(0, 4));
    console.log(`[measured, Linux] S3 through its mask ROM from flash 0x0: gaps ${romGaps.join(',')} cycles, identical to the direct boot`);
  }, 60_000);

  it('the S3 ROM refuses a misplaced image: at 0x10000 it reports an invalid header and never boots', async () => {
    const built = buildBlink('esp32s3', { outDir: fs.mkdtempSync('/tmp/blink-rom-'), halfCycles: HALF, pin: PIN });
    const { emu, logs } = await engine('none', 8);
    const flash = new Uint8Array(8 * 1024 * 1024).fill(0xff);
    flash.set(built.image, 0x10000);          // not where the S3 ROM looks for a bootable image
    emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), flash);
    emu.observe!(true);
    emu.boot!(false);
    let serial = '';
    const edges = [] as Array<{ cycle: number }>;
    for (let i = 0; i < 20; i += 1) {
      emu.run(HALF * 2);
      serial += emu.takeSerial!().chunks.map((c) => c.data).join('');
      edges.push(...emu.takeEvents!());
    }
    expect(`${serial}${logs.join('')}`).toMatch(/invalid header/);
    expect(edges.length).toBe(0);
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

// These need neither the engine nor the toolchain: they must run in the gate on any host, which is why they are not gated.
describe('the install check and the macro validation, on any host', () => {
  it('refuses a compiler directory with no pin marker', () => {
    const dir = fs.mkdtempSync('/tmp/blink-nopin-');
    expect(() => buildBlink('esp32s3', { cacheDir: dir, outDir: dir })).toThrow(/carries no \.xtensa-pin\.sha256/);
    expect(() => checkInstall(dir)).toThrow(/cannot be tied to the pin/);
  });

  it('refuses an install whose marker names a different archive than the pin', () => {
    const dir = fs.mkdtempSync('/tmp/blink-badpin-');
    const pin = PINS[BLINK_PIN_ID];
    const inst = path.join(dir, `${pin.name}-${pin.version}`);
    fs.mkdirSync(inst, { recursive: true });
    fs.writeFileSync(path.join(inst, '.xtensa-pin.sha256'), `${'f'.repeat(64)}\n`);
    expect(() => buildBlink('esp32s3', { cacheDir: dir, outDir: dir })).toThrow(/but the pin says/);
  });

});

d('the install on a prepared host', () => {
  it('the real install matches the pin, and the compiler path is derived from the pin, not typed here', () => {
    const dir = checkInstall(CACHE);
    expect(path.basename(dir)).toBe(`${PINS[BLINK_PIN_ID].name}-${PINS[BLINK_PIN_ID].version}`);
    expect(fs.readFileSync(path.join(dir, '.xtensa-pin.sha256'), 'utf8').trim()).toBe(PINS[BLINK_PIN_ID].sha256);
  });
});

describe('a passed compiler directory cannot quietly skip the install check', () => {
  it('refuses opts.bin unless the caller says so on purpose', () => {
    expect(() => buildBlink('esp32s3', { bin: '/tmp/not-a-toolchain' })).toThrow(/allowUnverifiedToolchain/);
    // with the flag it proceeds, and then fails on the missing compiler rather than on the marker
    expect(() => buildBlink('esp32s3', { bin: '/tmp/not-a-toolchain', allowUnverifiedToolchain: true })).toThrow(/no toolchain at/);
  });
});

describe('the macros are validated before they become -D text', () => {
  it('refuses a half period or a pin that is not an integer in range', () => {
    expect(() => buildBlink('esp32s3', { halfCycles: 1.5 })).toThrow(/halfCycles must be an integer in/);
    expect(() => buildBlink('esp32s3', { halfCycles: 0 })).toThrow(/halfCycles must be an integer in/);
    expect(() => buildBlink('esp32s3', { halfCycles: 2_000_000_000 })).toThrow(/halfCycles must be an integer in/);
    expect(() => buildBlink('esp32s3', { pin: 40 })).toThrow(/pin must be an integer in/);
    expect(() => buildBlink('esp32s3', { pin: '2; rm -rf /' } as unknown as { pin: number })).toThrow(/pin must be an integer in/);
  });
});

// FLIPPED ON PURPOSE (classic clock split). This used to pin "the classic timing defect": a CCOUNT-timed loop ran at a sixth of
// its intended rate, ratio 5.5..6.5, known gap mcu-classic-ccount-timing-factor. The ratio did not move and is still about 6,
// but it is not a defect: CCOUNT counts CPU cycles, the classic core runs at 40 MHz out of reset, and the S3 runs at 240 MHz,
// so the same CCOUNT half period lasts 240/40 = 6 times longer on the classic. What was wrong was the clock we REPORTED (240
// MHz next to a 40 MHz core), and esp32simClockRate.test.ts now pins that the reported clock is the live one.
// Old assertion, for the diff reader:  expect(ratio).toBeGreaterThan(5.5); expect(ratio).toBeLessThan(6.5);  // "defect"
d('a CCOUNT half period lasts as long as the clock the core runs at says it should', () => {
  it('the classic gap is the S3 gap times (S3 clock / classic clock) = 240 MHz / 40 MHz = 6, in the same reference ticks', async () => {
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const s3 = avg(intervals((await runBlink('esp32s3', HALF)).edges));
    const classic = avg(intervals((await runBlink('esp32', HALF)).edges));
    const ratio = classic / s3;
    const expected = 240_000_000 / 40_000_000; // S3 reset clock over the classic reset clock
    expect(ratio).toBeGreaterThan(expected * 0.92);
    expect(ratio).toBeLessThan(expected * 1.08);
    console.log(`[measured, Linux] classic/S3 gap ratio ${ratio.toFixed(4)} (${classic} vs ${s3} reference ticks for ${HALF} CCOUNT cycles); expected ${expected} from the two clocks`);
  }, 60_000);
});

describe('the app image checksum byte sits after the body, whatever the body length', () => {
  const xor = (b: Buffer) => b.reduce((a, x) => a ^ x, 0xef);
  // body = 24 (header) + 8 (segment header) + data. 16 * k - 32 bytes of data makes the body an exact multiple of 16, the case the
  // old formula got wrong (the checksum landed on the last data byte); the other lengths pin the cases the real ROM had checked.
  for (const n of [32, 64, 96, 88, 92, 28, 36]) {
    it(`data ${n} bytes -> body ${32 + n}: checksum is the last byte of the image and no data byte is overwritten`, () => {
      const data = Buffer.from(Array.from({ length: n }, (_, i) => (i * 7 + 1) & 0xff));
      const img = appImage({ entry: 0x40080000, segments: [{ addr: 0x40080000, data }], chipId: 0 });
      expect(img.length % 16).toBe(0);
      expect(img.length).toBeGreaterThan(32 + n - 1); // the checksum is past the body, not on its last byte
      expect(img.subarray(32, 32 + n).equals(data)).toBe(true); // every data byte intact
      expect(img[img.length - 1]).toBe(xor(data));
    });
  }
});
