// @vitest-environment node
// Real-engine check of slice 4: the chip ROM and a merged flash image boot through wasmEmu.loadMerged and boot(false).
// Needs ESP32SIM_DIR (pinned esp32sim checkout with its ROM ELFs and fixtures) and the gitignored jit.mjs copy; otherwise SKIPPED LOUDLY.
// The ROM ELFs and images are read from that checkout and never committed. Linux only; Windows and macOS are UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const need = ['web/wasm/esp32sim.wasm', 'web/wasm/fw/esp32s3_rev0_rom.elf', 'web/wasm/fw/esp32_rev300_rom.elf', 'hw/atech/flash-8M.bin', 'esp32/tests/fixtures/classic-camera/classic_camera.bin'];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath);
const d = describeEngine('esp32simMergedBoot', ok, 'the pinned engine checkout in ESP32SIM_DIR (the engine, both ROM ELFs, hw/atech/flash-8M.bin and the classic-camera image) and desktop/vendor/esp32sim/jit.mjs', 'Run: npm run esp32sim:fetch');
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
function classicImage(): Uint8Array {
  const C = 'esp32/tests/fixtures/classic-camera/';
  const img = new Uint8Array(4 * 1024 * 1024).fill(0xff);
  img.set(rd(C + 'bootloader/bootloader.bin'), 0x1000); img.set(rd(C + 'partition_table/partition-table.bin'), 0x8000); img.set(rd(C + 'classic_camera.bin'), 0x10000);
  return img;
}

d('real engine: merged flash image through the chip ROM', () => {
  it('S3 (bare board "none", 8 MB real flash dump): ROM and flash load, boot(false) runs 40M cycles', async () => {
    const { emu, pages } = await engine('none', 8);
    emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), rd('hw/atech/flash-8M.bin')); emu.boot(false); emu.run(40_000_000);
    expect(emu.cycles()).toBeGreaterThanOrEqual(40_000_000); expect(emu.poisoned()).toBe(false);
    console.log(`[measured, Linux, one run] S3 8 MB flash: ${pages()} wasm pages after boot and 40M cycles`);
  }, 60_000);
  it('classic (board "esp32", real camera bootloader, table and app in a 4 MB image): boot(false) runs 40M cycles', async () => {
    const { emu, pages } = await engine('esp32', 4);
    emu.loadMerged!(rd('web/wasm/fw/esp32_rev300_rom.elf'), classicImage()); emu.boot(false); emu.run(40_000_000);
    expect(emu.cycles()).toBeGreaterThanOrEqual(40_000_000); expect(emu.poisoned()).toBe(false);
    console.log(`[measured, Linux, one run] classic 4 MB flash: ${pages()} wasm pages after boot and 40M cycles`);
  }, 60_000);
  it('a ROM that is not an ELF is rejected by the engine as "rom load rejected" (and the flash is not loaded)', async () => {
    const { emu } = await engine('none', 8);
    expect(() => emu.loadMerged!(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), rd('hw/atech/flash-8M.bin'))).toThrow(/rom load rejected/);
  });
  it('the S3 ROM given to a classic engine (or the classic ROM to the S3) is a loud failure at load or boot, never a silent run', async () => {
    const a = await engine('esp32', 4);
    let failed = false; try { a.emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), classicImage()); a.emu.boot(false); a.emu.run(2_000_000); } catch { failed = true; }
    const b = await engine('none', 8); let failed2 = false; try { b.emu.loadMerged!(rd('web/wasm/fw/esp32_rev300_rom.elf'), rd('hw/atech/flash-8M.bin')); b.emu.boot(false); b.emu.run(2_000_000); } catch { failed2 = true; }
    console.log(`[measured] wrong-chip ROM: classic engine with S3 ROM failed=${failed}; S3 engine with classic ROM failed=${failed2}`);
    expect(failed).toBe(true); expect(failed2).toBe(true);
  }, 60_000);
  it('console (S4): the real S3 ROM and the dump firmware print on usb and uart0; takeSerial sees them and an input write does not fail', async () => {
    const { emu } = await engine('none', 8);
    emu.loadMerged!(rd('web/wasm/fw/esp32s3_rev0_rom.elf'), rd('hw/atech/flash-8M.bin')); emu.boot(false);
    const text: Record<string, string> = { usb: '', uart0: '', uart1: '' }; let dropped = 0;
    for (let i = 0; i < 20; i++) { emu.run(4_000_000); const b = emu.takeSerial!(); dropped += b.dropped; for (const c of b.chunks) text[c.src] += c.data; }
    expect(text.usb).toContain('ESP-ROM:esp32s3'); expect(text.uart0).toContain('ESP-ROM:esp32s3'); expect(text.usb).toContain('ATECH BOOT');
    expect(dropped).toBe(0);
    emu.sendSerial!('usb', 'ping\n'); emu.run(4_000_000); emu.takeSerial!();
    console.log(`[measured, Linux] S3 console: usb ${text.usb.length} chars, uart0 ${text.uart0.length} chars in 80M cycles; the same ROM text appears on both usb and uart0`);
  }, 60_000);
});
