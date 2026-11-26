// Diagnostic probe, not a test: what the pinned esp32sim.wasm does when a memory.grow is refused.
// Usage: node scripts/probe-esp32sim-grow.mjs --wasm /path/to/esp32sim.wasm [--max-pages 400]
//   or:  ESP32SIM_WASM=/path/to/esp32sim.wasm node scripts/probe-esp32sim-grow.mjs
// Prints the wasm sha256 and the node version first. Probing after a trap (the alloc line) is diagnostic ONLY:
// the application must never call the module again after a trap (see docs/notes/xtensa-s2-design.md).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { setMemoryMax } from './wasm-limits.mjs';
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const wasmPath = arg('--wasm') ?? process.env.ESP32SIM_WASM;
if (!wasmPath) { console.error('give --wasm PATH or set ESP32SIM_WASM'); process.exit(2); }
const maxPages = Number(arg('--max-pages') ?? 400);
if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 65536) { console.error('bad --max-pages'); process.exit(2); }
const raw = new Uint8Array(fs.readFileSync(wasmPath));
console.log('node', process.version, '| wasm sha256', crypto.createHash('sha256').update(raw).digest('hex'), '| bytes', raw.length, '| max pages', maxPages);
const bytes = setMemoryMax(raw, maxPages);
for (const [board, flash, psram] of [['esp32c3', 4, 0], ['none', 16, 8], ['esp32', 16, 4]]) {
  const logs = []; let w;
  const { instance } = await WebAssembly.instantiate(bytes, { env: { host_jit_compile: () => 0, host_jit_release: () => {}, host_log: (p, n) => logs.push(Buffer.from(w.memory.buffer, p, n).toString()), host_profile_now: () => performance.now() } });
  w = instance.exports; const e = new TextEncoder().encode(board); const p = w.esp32sim_alloc(e.length); new Uint8Array(w.memory.buffer).set(e, p);
  let h; try { h = w.esp32sim_new(p, e.length, flash, psram); } catch (x) { h = 'THROW ' + x.constructor.name + ': ' + x.message; }
  console.log(board, flash, psram, '->', h, '| pages', w.memory.buffer.byteLength / 65536, '| logs', JSON.stringify(logs).slice(0, 200));
}
