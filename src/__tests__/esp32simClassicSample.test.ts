// @vitest-environment node
// Classic ESP32 sample firmware (ledger draft option: NO committed binary). The three esp32sim classic-hello files are read from
// ESP32SIM_DIR, pinned by sha256, merged in memory, validated by our own validator and booted on the real engine. This is the classic
// counterpart of esp32simS3Sample.test.ts and completes the design's "hello world on both chips" (xtensa-s2-design.md section 8).
// Generic-model; Linux only, Windows and macOS UNVERIFIED. Needs ESP32SIM_DIR (pinned esp32sim checkout with its ROM ELFs and fixtures)
// and the gitignored jit.mjs copy; otherwise SKIPPED LOUDLY. The ROM ELF and images are read from that checkout and never committed.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { validateMergedImage, TABLE_OFFSET } from '../simulation/esp32sim/mergedImage';
import { tupleFor } from '../simulation/esp32sim/engineKinds';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const FW = 'web/wasm/fw/public/';
// The ptable sha equals the S3 hello one: both are the same upstream default partition table, measured, not assumed.
const PIN: Record<string, string> = { 'classic-hello-bootloader.bin': 'faa4ac0961a9ec6c02d865c874c82bfe0a01225491b89d54fe4b7393f712be2a', 'classic-hello-ptable.bin': '7f00b6c042a89b15b0cac534f82ed988caf29278ff5700b0c511eb1b5bb7c820', 'classic-hello_world.bin': 'fa4307fe9545e6599155ac38ad61205946b3f56e92890ad10a69c1592e120cdd' };
// The classic rev3.0 mask ROM is pinned too (a stable third-party file; same sha as engines/esp32sim/pin.json). The wasm is NOT
// pinned: it is rebuilt locally, so its sha256 is printed in the measured line instead.
const ROM = 'web/wasm/fw/esp32_rev300_rom.elf';
const ROM_SHA = '920b70635440517866aab2230964a570d2cf2b676658d93c52fbac108c1cca31';
const need = ['web/wasm/esp32sim.wasm', ROM, ...Object.keys(PIN).map((f) => FW + f)];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath);
const d = describeEngine('esp32simClassicSample', ok, 'the pinned engine checkout in ESP32SIM_DIR (web/wasm/esp32sim.wasm, the classic ROM ELF and the three classic-hello images) and desktop/vendor/esp32sim/jit.mjs', 'Run: npm run esp32sim:fetch');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));

async function engine(board: string, flashMb: number) {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  return { emu: buildWasmEmulator(w, { board, flashMb, useJit: false }, logs), logs, pages: () => w.memory.buffer.byteLength / 65536 };
}
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');
/** Read one hello file and refuse it unless its sha256 is the pinned one, so every test that uses the image is hash-verified on its own. */
function pinned(name: string): Uint8Array {
  const b = rd(FW + name);
  const got = sha(b);
  if (got !== PIN[name]) throw new Error(`${name}: sha256 ${got} is not the pinned ${PIN[name]}`);
  return b;
}
const TUPLE = tupleFor('esp32-devkit-v1')!;
function classicImage(): Uint8Array {
  const img = new Uint8Array(TUPLE.flashMb * 1024 * 1024).fill(0xff);
  img.set(pinned('classic-hello-bootloader.bin'), TUPLE.bootloaderOffset); // classic boots the bootloader at 0x1000, not 0x0
  img.set(pinned('classic-hello-ptable.bin'), TABLE_OFFSET);
  img.set(pinned('classic-hello_world.bin'), 0x10000);
  return img;
}

d('classic ESP32 sample firmware from ESP32SIM_DIR (nothing committed)', () => {
  it('the three files and the ROM match their pinned sha256 (the checkout cannot drift silently)', () => {
    for (const [f, h] of Object.entries(PIN)) expect(sha(rd(FW + f)), f).toBe(h);
    expect(sha(rd(ROM)), ROM).toBe(ROM_SHA);
  });
  it('the chip id in the real images is the tuple value (0x0000 for classic), read not remembered', () => {
    const app = pinned('classic-hello_world.bin'), bl = pinned('classic-hello-bootloader.bin');
    expect(app[12] | (app[13] << 8)).toBe(TUPLE.chipId);
    expect(bl[12] | (bl[13] << 8)).toBe(TUPLE.chipId);
    expect(TUPLE.chipId).toBe(0);
  });
  it('the merged image passes our validator, and a bad bootloader header is refused', () => {
    expect(validateMergedImage(classicImage(), TUPLE).ok).toBe(true);
    const bad = classicImage(); bad[TUPLE.bootloaderOffset] = 0x00; // not an image header
    expect(validateMergedImage(bad, TUPLE).ok).toBe(false);
  });
  it('an S3 app in a classic image is refused by the chip id (cross-kind swap)', () => {
    const img = classicImage();
    img[0x10000 + 12] = 9; img[0x10000 + 13] = 0; // claim the S3 chip id
    const r = validateMergedImage(img, TUPLE);
    expect(r.ok).toBe(false);
  });
  it('the image reader itself refuses a file whose hash differs (so the boot test alone is verified)', () => {
    const keep = PIN['classic-hello_world.bin']; PIN['classic-hello_world.bin'] = '0'.repeat(64);
    try { expect(() => classicImage()).toThrow(/not the pinned/); } finally { PIN['classic-hello_world.bin'] = keep; }
  });
  it('boots on the real engine and prints on the console (uart0), with no dropped bytes', async () => {
    const { emu, pages } = await engine('esp32', TUPLE.flashMb);
    const rom = rd(ROM); if (sha(rom) !== ROM_SHA) throw new Error(`${ROM}: sha256 ${sha(rom)} is not the pinned ${ROM_SHA}`);
    emu.loadMerged!(rom, classicImage()); emu.boot(false);
    let out = ''; let dropped = 0; const perSrc: Record<string, number> = {};
    for (let i = 0; i < 20; i++) { emu.run(4_000_000); const b = emu.takeSerial!(); dropped += b.dropped; for (const c of b.chunks) { out += c.data; perSrc[c.src] = (perSrc[c.src] ?? 0) + c.data.length; } }
    expect(dropped).toBe(0);
    expect(out).toContain('Hello world!');
    expect(out.length).toBeGreaterThan(400);
    expect(perSrc.uart0 ?? 0).toBeGreaterThan(0); // the classic chip has no USB-CDC: its console is UART0
    expect(pages()).toBeLessThanOrEqual(2048); // the declared build-level memory ceiling in pin.json
    console.log(`[measured, Linux, one run] classic hello sample: console ${out.length} chars (${JSON.stringify(perSrc)}) in 80M cycles; app printed Hello world: ${out.includes('Hello world!')}; final memory ${pages()} pages; esp32sim.wasm sha256 ${sha(rd('web/wasm/esp32sim.wasm'))}; ROM sha256 ${ROM_SHA}`);
  }, 60_000);
  it('T5: the IDF image keeps its own clock: cpu_hz follows what the bootloader and app program', async () => {
    const { emu } = await engine('esp32', TUPLE.flashMb);
    emu.loadMerged!(rd(ROM), classicImage()); emu.boot(false);
    const seen: number[] = [];
    const rate = (): number => (typeof emu.cpuHz === 'function' ? emu.cpuHz() : emu.hz);
    seen.push(rate());
    const products: Array<{ hz: number; tpi: number }> = []; // per slice, only while the core executes (a sleeping core retires no instructions)
    for (let i = 0; i < 400; i++) {
      const c0 = emu.cycles(), n0 = emu.insns!(); emu.run(200_000);
      const hz = rate(); if (hz !== seen[seen.length - 1]) seen.push(hz);
      const dn = (emu.insns?.() ?? 0) - (n0 ?? 0); if (dn > 50_000) products.push({ hz, tpi: (emu.cycles() - c0) / dn });
    }
    console.log(`[measured, Linux, one run] classic hello clock sequence ${seen.join(' -> ')} Hz; ${products.length} busy slices, ticks/insn by rate: ${[...new Set(products.map((p) => p.hz))].map((hz) => { const t = products.filter((p) => p.hz === hz).map((p) => p.tpi); return `${hz}: ${(t.reduce((x, y) => x + y, 0) / t.length).toFixed(3)}`; }).join(', ')}`);
    expect(seen[0]).toBe(40_000_000); // out of reset
    expect(seen.length).toBeGreaterThan(1); // the image programmed the clock itself, nothing in our code overrode it
    expect(products.length).toBeGreaterThan(5);
    // Not asserted per slice: a real IDF image changes clocks mid-slice, waits on devices and sleeps, so ticks per instruction is
    // only a clean 240e6/cpu_hz for the register-level blink (T1/T3). Here the claim is that the engine FOLLOWS the image: the clock
    // moved off 40 MHz on its own, ended on a PLL rate, and no tick is ever priced slower than the live clock allows.
    expect(seen[seen.length - 1]).toBeGreaterThan(40_000_000);
    for (const p of products) expect((p.hz * p.tpi) / 240_000_000).toBeLessThan(1.1);
  }, 90_000);
});
