// @vitest-environment node
// S3 sample firmware (ledger draft option: NO committed binary). The three esp32sim hello files are read from ESP32SIM_DIR, pinned by sha256,
// merged in memory, validated by our own validator and booted on the real engine. Generic-model; Linux only, Windows and macOS UNVERIFIED.
// Needs ESP32SIM_DIR (pinned esp32sim checkout with its ROM ELFs and fixtures) and the gitignored jit.mjs copy; otherwise SKIPPED LOUDLY.
// The ROM ELFs and images are read from that checkout and never committed. Linux only; Windows and macOS are UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { validateMergedImage } from '../simulation/esp32sim/mergedImage';
import { tupleFor } from '../simulation/esp32sim/engineKinds';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const FW = 'web/wasm/fw/public/';
const PIN: Record<string, string> = { 'hello-bootloader.bin': '7efecb4df4463ece11ab286068a505ecd174f66fd4aacc53d887fcb9c18f0579', 'hello-ptable.bin': '7f00b6c042a89b15b0cac534f82ed988caf29278ff5700b0c511eb1b5bb7c820', 'hello_world.bin': 'd9142e72453e8b71f6903f4dd869a4ee09c34d94cfafcb4f4309f8d2bf9040c9' };
// The S3 mask ROM is pinned too (a stable third-party file). The wasm is NOT pinned: it is rebuilt locally, so its sha256 is printed in the measured line instead.
const ROM = 'web/wasm/fw/esp32s3_rev0_rom.elf';
const ROM_SHA = 'c0ce0f338d1de1bdc6efbef1591779a2a42c1ab7d759d3c6ae8ae63a7dd34cfd';
const need = ['web/wasm/esp32sim.wasm', 'web/wasm/fw/esp32s3_rev0_rom.elf', ...Object.keys(PIN).map((f) => FW + f)];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath);
const d = describeEngine('esp32simS3Sample', ok, 'the pinned engine checkout in ESP32SIM_DIR (web/wasm/esp32sim.wasm, the S3 ROM ELF and the three hello images) and desktop/vendor/esp32sim/jit.mjs', 'Run: npm run esp32sim:fetch');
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
function s3Image(): Uint8Array {
  const img = new Uint8Array(8 * 1024 * 1024).fill(0xff);
  img.set(pinned('hello-bootloader.bin'), 0); img.set(pinned('hello-ptable.bin'), 0x8000); img.set(pinned('hello_world.bin'), 0x10000);
  return img;
}

d('S3 sample firmware from ESP32SIM_DIR (nothing committed)', () => {
  it('the three files match their pinned sha256 (the checkout cannot drift silently)', () => {
    for (const [f, h] of Object.entries(PIN)) expect(sha(rd(FW + f)), f).toBe(h);
    expect(sha(rd(ROM)), ROM).toBe(ROM_SHA);
  });
  it('the merged 8 MB image passes our validator, and a bad bootloader header is refused', () => {
    const t = { ...tupleFor('esp32-s3')!, flashMb: 8 };
    expect(validateMergedImage(s3Image(), t).ok).toBe(true);
    const bad = s3Image(); bad[0] = 0x00; // not an image header
    expect(validateMergedImage(bad, t).ok).toBe(false);
  });
  it('the image reader itself refuses a file whose hash differs (so the boot test alone is verified)', () => {
    const keep = PIN['hello_world.bin']; PIN['hello_world.bin'] = '0'.repeat(64);
    try { expect(() => s3Image()).toThrow(/not the pinned/); } finally { PIN['hello_world.bin'] = keep; }
  });
  it('boots on the real engine and prints on the console (usb), with no dropped bytes', async () => {
    const { emu } = await engine('none', 8);
    const rom = rd(ROM); if (sha(rom) !== ROM_SHA) throw new Error(`${ROM}: sha256 ${sha(rom)} is not the pinned ${ROM_SHA}`);
    emu.loadMerged!(rom, s3Image()); emu.boot(false);
    let usb = ''; let dropped = 0;
    for (let i = 0; i < 20; i++) { emu.run(4_000_000); const b = emu.takeSerial!(); dropped += b.dropped; for (const c of b.chunks) if (c.src === 'usb') usb += c.data; }
    expect(usb).toContain('ESP-ROM:esp32s3'); expect(dropped).toBe(0);
    expect(usb.length).toBeGreaterThan(400);
    expect(usb).toContain('Calling app_main()'); expect(usb).toContain('Hello world!'); expect(usb).toContain('This is esp32s3 chip with 2 CPU core(s)');
    console.log(`[measured, Linux, one run] S3 hello sample: usb ${usb.length} chars in 80M cycles; app printed Hello world: ${usb.includes('Hello world!')}; esp32sim.wasm sha256 ${sha(rd('web/wasm/esp32sim.wasm'))}; ROM sha256 ${ROM_SHA}`);
  }, 60_000);
});
