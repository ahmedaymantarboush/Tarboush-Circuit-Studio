// Block JIT on the pin path: (1) is it on, (2) does it change what the pins do, (3) how much faster.
// Finding behind this gate: esp32sim's block JIT also runs the RISC-V C3 (and the Xtensa S3). Pins created with the default
// (jit off) ran busy loops at ~72 M instr/s; with JIT on the same firmware runs several times faster with identical edges.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createPinEmu } from './pins/esp32-pins.mjs';
import { blinkApp, mirrorApp, espImage } from './pins/rv32.mjs';

const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('FAIL: ESP32SIM_DIR not set'); process.exit(1); }
let n = 0; const ok = (s) => { n++; console.log('ok  ', s); };

execFileSync('sh', ['fixtures/rust-blink/build.sh'], { stdio: 'ignore' });
const raw = readFileSync('fixtures/rust-blink/target/blink.bin'), words = [];
for (let i = 0; i < raw.length; i += 4) words.push(raw.readUInt32LE(i));
const rustBlink = espImage(words, 0x40380000);

/** Run `total` cycles in `slice` steps; `inputs` = [{at, pin, level}] applied at slice boundaries (same boundaries for both modes). */
async function trace(img, useJit, total, inputs = [], slice = 8000) {
  const emu = await createPinEmu({ simDir, board: 'esp32c3', useJit });
  emu.loadApp(img); emu.boot(); emu.observe(true);
  let ev = [], k = 0;
  while (emu.cycles() < total) {
    while (k < inputs.length && emu.cycles() >= inputs[k].at) { emu.setInput(inputs[k].pin, inputs[k].level); k++; }
    emu.run(slice); ev = ev.concat(emu.takeEvents());
  }
  const out = { ev, cycles: emu.cycles(), insns: emu.insns(), st2: emu.gpioState(2), st4: emu.gpioState(4) }; emu.dispose(); return out;
}
function same(a, b, what) {
  assert.equal(a.cycles, b.cycles, `${what}: cycles`); assert.equal(a.insns, b.insns, `${what}: insns`);
  assert.equal(a.ev.length, b.ev.length, `${what}: edge count ${a.ev.length} vs ${b.ev.length}`);
  a.ev.forEach((e, i) => assert.ok(e.cycle === b.ev[i].cycle && e.pin === b.ev[i].pin && e.level === b.ev[i].level, `${what}: edge ${i} differs ${JSON.stringify(e)} vs ${JSON.stringify(b.ev[i])}`));
  assert.deepEqual(a.st2, b.st2); assert.deepEqual(a.st4, b.st4);
}
for (const [name, img, total] of [['hand blink, delay 1000', blinkApp(2, 1000), 2e6], ['hand blink, delay 40000 (1 kHz)', blinkApp(2, 40000), 2e7], ['compiled Rust blink', rustBlink, 2e6]]) {
  const a = await trace(img, false, total), b = await trace(img, true, total);
  same(a, b, name); ok(`JIT on/off identical: ${name}: ${a.ev.length} edges, same cycles, insns, pad state`);
}
{
  const inputs = [{ at: 40000, pin: 3, level: 1 }, { at: 80000, pin: 3, level: 0 }, { at: 120000, pin: 3, level: 1 }];
  const img = mirrorApp(3, 4), a = await trace(img, false, 200000, [{ at: 0, pin: 3, level: 0 }, ...inputs]), b = await trace(img, true, 200000, [{ at: 0, pin: 3, level: 0 }, ...inputs]);
  same(a, b, 'mirror'); assert.ok(a.ev.filter((e) => e.pin === 4).length >= 3);
  ok(`JIT on/off identical with inputs set from outside: mirror: ${a.ev.length} edges`);
}
async function rtf(useJit, delay, secs) {
  const emu = await createPinEmu({ simDir, board: 'esp32c3', ...(useJit === 'default' ? {} : { useJit }) });
  emu.warmUp('esp32c3'); emu.loadApp(blinkApp(2, delay)); emu.boot(); emu.observe(true);
  const first = performance.now(); emu.run(emu.hz * 0.005); const firstMs = performance.now() - first;
  const t0 = performance.now(); while (emu.cycles() < emu.hz * secs) { emu.run(emu.hz * 0.005); emu.takeEvents(); }
  const r = { rtf: (secs * 1000) / (performance.now() - t0), firstMs }; emu.dispose(); return r;
}
const off = await rtf(false, 40000, 0.5), on = await rtf(true, 40000, 0.5);
assert.ok(on.rtf >= 1, `JIT busy-wait 1 kHz blink ${on.rtf.toFixed(2)}x real time`);
assert.ok(on.rtf >= 2 * off.rtf, `JIT speedup ${(on.rtf / off.rtf).toFixed(1)}x`);
assert.ok(on.firstMs < 100, `first 5 ms frame with JIT ${on.firstMs.toFixed(0)} ms`);
ok(`1 kHz busy-wait blink on C3: interpreter ${off.rtf.toFixed(2)}x, JIT ${on.rtf.toFixed(2)}x real time (${(on.rtf / off.rtf).toFixed(1)}x faster); first 5 ms frame with JIT ${on.firstMs.toFixed(1)} ms`);
const def = await rtf('default', 40000, 0.5);
assert.ok(def.rtf >= 1, `createPinEmu default (no useJit option): ${def.rtf.toFixed(2)}x real time, so the pin worker must default to JIT on`);
ok(`createPinEmu default has JIT on: ${def.rtf.toFixed(2)}x real time`);
console.log(`\n${n} jit checks passed`);
