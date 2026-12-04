// @vitest-environment node
// The N16R8 board kind, which is the module the owner actually has: 16 MB of flash and 8 MB of octal PSRAM. This checks the
// worker message its row produces, and - gated on the pinned engine and the fetched toolchain - that the S3 blink really
// boots through the mask ROM on a 16 MB / 8 MB engine, so the board is on the real engine and not the generic executor.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { buildBlink } from '../../scripts/xtensa-blink.mjs';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { mergedImage } from './helpers/mergedFixture';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const CACHE = process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
const ROM_ELF = 'web/wasm/fw/esp32s3_rev0_rom.elf';
const ok = !!D && fs.existsSync(path.join(D, 'web/wasm/esp32sim.wasm')) && fs.existsSync(path.join(D, ROM_ELF)) && fs.existsSync(jitPath) && fs.existsSync(path.join(CACHE, 'xtensa-esp-elf-16.2.0_20261109'));
const d = describeEngine('esp32simN16R8Boot', ok, 'the pinned engine checkout in ESP32SIM_DIR (the engine and the S3 ROM ELF), desktop/vendor/esp32sim/jit.mjs and the fetched Xtensa toolchain in XTENSA_CACHE_DIR', 'Run: npm run esp32sim:fetch and node scripts/xtensa-toolchain.mjs');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));
const PIN = 2;
const HALF = 200_000;

describe('the N16R8 board kind is the same chip with its own row', () => {
  it('its worker message is a 16 MB flash image with 8 MB of PSRAM and it passes the worker gate', () => {
    const row = KIND_TUPLES['esp32-s3-n16r8'];
    const init = { cmd: 'init', kind: 'esp32-s3-n16r8', board: row.engineBoard, boardId: 'n16', app: mergedImage(row), rom: new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), outputPins: [2], inputPins: [], wasm: new Uint8Array([0, 97, 115, 109]) };
    const chk = checkMessage(init);
    expect(chk.refuse).toBeUndefined();
    expect(chk.msg).not.toBeNull();
    expect(chk.msg).toMatchObject({ flashMb: 16, psramMb: 8 });
  });
});

async function engine() {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  return { emu: buildWasmEmulator(w, { board: 'none', flashMb: 16, psramMb: 8, useJit: false }, logs), logs };
}

d('the N16R8 kind boots real firmware through the mask ROM', () => {
  it('the S3 blink runs from flash 0x0 on a 16 MB / 8 MB engine and the ROM jumps to its entry', async () => {
    const built = buildBlink('esp32s3', { outDir: fs.mkdtempSync('/tmp/n16r8-'), halfCycles: HALF, pin: PIN });
    const { emu, logs } = await engine();
    const flash = new Uint8Array(16 * 1024 * 1024).fill(0xff);
    flash.set(built.image, 0);
    emu.loadMerged!(rd(ROM_ELF), flash);
    emu.observe!(true);
    emu.boot!(false);
    let serial = '';
    const edges = [] as Array<{ cycle: number; pin: number; level: boolean }>;
    for (let i = 0; i < 60 && edges.length < 5; i += 1) {
      emu.run(HALF * 2);
      serial += emu.takeSerial!().chunks.map((c) => c.data).join('');
      edges.push(...emu.takeEvents!());
    }
    const text = `${serial}${logs.join('')}`;
    expect(text).toContain('entry 0x4037');
    expect(edges.length).toBeGreaterThanOrEqual(4);
    const gaps = edges.slice(1).map((e, i) => e.cycle - edges[i].cycle);
    for (const g of gaps) expect(Math.abs(g - HALF) / HALF).toBeLessThan(0.02);
    const romLine = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).join(' / ');
    console.log(`[measured, Linux] esp32-s3-n16r8 (16 MB flash, 8 MB PSRAM) boots through its mask ROM: ${romLine} ; ${edges.length} edges, gaps ${gaps.join(',')} cycles`);
  }, 120_000);
});
