// Ground-truth run: a REAL ESP-IDF esp_psram_init image on the pinned engine, through the mask ROM. NOT part of the gate and never
// counted as a pass there: it needs an ESP-IDF build this repo does not carry. It prints one line per case and compares it with the
// answers pinned today. Exit codes: 0 every case matched the pinned answer, 1 a case differed, 2 SKIPPED (an input is missing; this
// is NOT a pass).
//
//   npm run xcheck:psram-idf
//   PSRAM_IDF_BUILDS=<dir holding build-oct and build-quad> ESP32SIM_DIR=<engine checkout> npm run xcheck:psram-idf
//
// Build the two images with ESP-IDF v5.5.4 (see docs/notes/s3-psram-one-mode-design.md): an app whose app_main prints
// "psram_init: initialized=%d size=%u" from esp_psram_is_initialized and esp_psram_get_size, built for esp32s3 at 40 MHz with
// CONFIG_SPIRAM=y and CONFIG_SPIRAM_MODE_OCT=y (build-oct) or CONFIG_SPIRAM_MODE_QUAD=y (build-quad), 8 MB flash. Each build dir
// needs bootloader/bootloader.bin, partition_table/partition-table.bin and psram_init.bin. Linux only; silicon, Windows, macOS UNVERIFIED.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildWasmEmulator } from '../src/simulation/esp32sim/wasmEmu';

const D = process.env.ESP32SIM_DIR ?? '';
const BUILDS = process.env.PSRAM_IDF_BUILDS ?? path.join(process.env.HOME ?? '', 'idf', 'proj', 'psram_init');
const jitPath = path.resolve(__dirname, '../desktop/vendor/esp32sim/jit.mjs');
const need = [path.join(D, 'web/wasm/esp32sim.wasm'), path.join(D, 'web/wasm/fw/esp32s3_rev0_rom.elf'), jitPath,
  ...['oct', 'quad'].flatMap((m) => ['bootloader/bootloader.bin', 'partition_table/partition-table.bin', 'psram_init.bin'].map((f) => path.join(BUILDS, `build-${m}`, f)))];
const missing = need.filter((f) => !f || !fs.existsSync(f));
if (missing.length) {
  console.log(`SKIPPED (exit 2, not a pass): missing input(s):\n  ${missing.join('\n  ')}\nSet ESP32SIM_DIR (engine checkout with web/wasm) and PSRAM_IDF_BUILDS (dir with build-oct and build-quad from ESP-IDF v5.5.4).`);
  process.exit(2);
}
const rd = (f: string) => new Uint8Array(fs.readFileSync(f));
const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

type Fault = { addr: number; write: boolean; cause: number };
async function run(mode: 'oct' | 'quad', psramMb: number) {
  const { createJitHost } = await import(jitPath);
  const logs: string[] = []; let w: any; const dec = new TextDecoder();
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(rd(path.join(D, 'web/wasm/esp32sim.wasm')), { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p: number, n: number) => { logs.push(dec.decode(new Uint8Array(w.memory.buffer).subarray(p, p + n))); } } });
  w = instance.exports;
  const emu = buildWasmEmulator(w, { board: 'none', flashMb: 8, psramMb, useJit: false }, logs);
  const b = path.join(BUILDS, `build-${mode}`);
  const flash = new Uint8Array(8 * 1024 * 1024).fill(0xff);
  flash.set(rd(path.join(b, 'bootloader/bootloader.bin')), 0);
  flash.set(rd(path.join(b, 'partition_table/partition-table.bin')), 0x8000);
  flash.set(rd(path.join(b, 'psram_init.bin')), 0x10000);
  emu.loadMerged!(rd(path.join(D, 'web/wasm/fw/esp32s3_rev0_rom.elf')), flash); emu.observe!(true); emu.boot!(false);
  let text = ''; const faults: Fault[] = []; let stop = '';
  for (let i = 0; i < 300 && !stop; i += 1) {
    try { emu.run(1_000_000); } catch (e) { stop = String(e); }
    text += emu.takeSerial!().chunks.map((c: any) => c.data).join('');
    for (let k = 0; k < 40; k += 1) { const f = (emu as any).takeFault(); if (!f) break; faults.push(f); }
    if (/psram_init: initialized=|abort\(\)|Guru Meditation|Rebooting/.test(text)) break;
  }
  const m = /psram_init: initialized=(\d) size=(\d+)/.exec(text);
  const result = m ? `initialized=${m[1]} size=${m[2]}` : /not connected/.test(text) ? 'abort: PSRAM chip is not connected, or wrong PSRAM line mode' : /Guru Meditation Error: Core  0 panic'ed \((\w+)\)/.exec(text)?.[0].replace(/Guru Meditation Error: Core  0 panic'ed /, 'panic ') ?? `no result${stop ? ` (${stop})` : ''}`;
  return { result, causes: faults.map((f) => `${f.cause}@0x${f.addr.toString(16)}${f.write ? 'w' : 'r'}`) };
}

// The answers pinned today (engine 1.100.1 wasm, patches 0001-0007). A later engine slice changes them on purpose.
const CASES: Array<{ mode: 'oct' | 'quad'; mb: number; result: string; causes: string[]; note: string }> = [
  { mode: 'oct', mb: 8, result: 'initialized=1 size=8388608', causes: [], note: 'octal driver on an 8 MB part: clean' },
  { mode: 'quad', mb: 8, result: 'initialized=1 size=8388608', causes: ['6@0x2w', '6@0x3r'], note: 'quad driver on 8 MB: correct firmware raises 2 cause-6 notices (false positives)' },
  { mode: 'quad', mb: 2, result: 'initialized=1 size=2097152', causes: ['6@0x2w', '6@0x3r'], note: 'quad driver on 2 MB: same 2 false positives' },
  { mode: 'oct', mb: 2, result: "panic (StoreProhibited)", causes: ['4@0x4040r', '1@0x3c230000w'], note: 'octal driver on a 2 MB (quad) part: should stop at the connected check, crashes later instead' },
  { mode: 'oct', mb: 0, result: 'abort: PSRAM chip is not connected, or wrong PSRAM line mode', causes: [], note: 'no PSRAM: matches the source' },
  { mode: 'quad', mb: 0, result: 'abort: PSRAM chip is not connected, or wrong PSRAM line mode', causes: [], note: 'no PSRAM: matches the source' },
];
(async () => {
  console.log(`engine wasm sha256 ${sha(path.join(D, 'web/wasm/esp32sim.wasm'))}`);
  for (const m of ['oct', 'quad']) console.log(`build-${m} psram_init.bin sha256 ${sha(path.join(BUILDS, `build-${m}`, 'psram_init.bin'))}`);
  let bad = 0; let falseCause6 = 0;
  for (const c of CASES) {
    const r = await run(c.mode, c.mb);
    const ok = r.result === c.result && JSON.stringify(r.causes) === JSON.stringify(c.causes);
    if (c.result.startsWith('initialized=1')) falseCause6 += r.causes.filter((x) => x.startsWith('6@')).length;
    if (!ok) bad += 1;
    console.log(`${ok ? 'MATCH ' : 'DIFFER'} ${c.mode} image, ${c.mb} MB: ${r.result}; notices [${r.causes.join(' ')}]${ok ? '' : `\n         pinned: ${c.result}; [${c.causes.join(' ')}]`}  (${c.note})`);
  }
  console.log(`false cause-6 notices on runs where the driver succeeded: ${falseCause6} (the input a shipped fix must bring to 0)`);
  process.exit(bad ? 1 : 0);
})();
