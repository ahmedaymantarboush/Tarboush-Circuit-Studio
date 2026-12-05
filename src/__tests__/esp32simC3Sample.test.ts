// @vitest-environment node
// The built-in ESP32-C3 sample, booted on the real engine. Nothing else in the tree runs this image: the panel offers it, the
// validator accepts it, and until this file existed no test put it on a board. It is an app image (IROM only, no DROM segment),
// so it boots directly on the C3 without a bootloader. Linux only; Windows and macOS UNVERIFIED. Needs ESP32SIM_DIR and the
// gitignored jit.mjs copy; otherwise the file FAILS under the gate and says what is missing (helpers/engineRequired).
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { buildWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { assembleEspC3AppImage, parseRawBinary } from '../simulation/firmwareParsers';
import { tupleFor } from '../simulation/esp32sim/engineKinds';

const D = process.env.ESP32SIM_DIR;
const jitPath = path.resolve(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
const need = ['web/wasm/esp32sim.wasm'];
const ok = !!D && need.every((f) => fs.existsSync(path.join(D, f))) && fs.existsSync(jitPath);
const d = describeEngine('esp32simC3Sample', ok, 'the pinned engine checkout in ESP32SIM_DIR (web/wasm/esp32sim.wasm) and desktop/vendor/esp32sim/jit.mjs', 'Run: npm run esp32sim:fetch');
const rd = (f: string) => new Uint8Array(fs.readFileSync(path.join(D!, f)));

async function engine() {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any;
  const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd('web/wasm/esp32sim.wasm'), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const t = tupleFor('esp32-c3')!;
  return { emu: buildWasmEmulator(w, { board: t.engineBoard, flashMb: t.flashMb, useJit: false }, logs), logs };
}

d('C3 sample firmware, booted on the engine', () => {
  it('the sample is an app image for this chip and the engine boots it without falling back', async () => {
    const { emu, logs } = await engine();
    emu.loadApp!(Uint8Array.from(assembleEspC3AppImage()));
    expect(() => emu.boot(true)).not.toThrow();
    // A boot that fell back to the built-in executor is named in the engine's own log, so the log is what this asserts.
    expect(logs.join(' ')).not.toMatch(/limited built-in executor/);
  }, 60_000);

  it('GPIO2 is driven as an output and toggles', async () => {
    const { emu } = await engine();
    emu.loadApp!(Uint8Array.from(assembleEspC3AppImage()));
    emu.boot(true);
    emu.observe!(true);
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      emu.run(200_000);
      const s: any = emu.gpioState!(2);
      const level = s && typeof s === 'object' ? (s.level ?? s.out ?? s.value) : s;
      if (seen.length === 0 || seen[seen.length - 1] !== level) seen.push(level);
    }
    expect(seen.length).toBeGreaterThan(1); // it toggled at least once
    console.log(`[measured, Linux, one run] C3 sample on the engine: GPIO2 transitions ${seen.length - 1}, states ${seen.join(',')}`);
  }, 60_000);

  it('the image as the uploader parses it still boots on the engine', async () => {
    // The parser now hands the fallback the image's segments instead of one block at 0x10000. The engine reads the bytes,
    // not the blocks, so this pins that the bytes it receives are still the whole image and still boot.
    const info = parseRawBinary(Uint8Array.from(assembleEspC3AppImage()), 'c3.bin').info;
    const { emu, logs } = await engine();
    emu.loadApp!(Uint8Array.from(info.bytes));
    expect(() => emu.boot(true)).not.toThrow();
    expect(logs.join(' ')).not.toMatch(/limited built-in executor/);
  }, 60_000);
});
