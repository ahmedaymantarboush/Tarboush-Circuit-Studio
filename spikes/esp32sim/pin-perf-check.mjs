// Performance gate for the pin path. Real time factor (RTF) = emulated seconds / wall seconds, in this process (Node, same V8 as Electron).
// Findings it guards: edge logging is not the cost; first-frame warm-up is (fixed by warmUp); busy-wait firmware is bounded by the core.
// Absolute RTF depends on the machine: the numbers are printed, only ratios and the idle-heavy floor are asserted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPinEmu } from './pins/esp32-pins.mjs';
import { blinkApp } from './pins/rv32.mjs';

const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('FAIL: ESP32SIM_DIR not set'); process.exit(1); }
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const ms = () => performance.now();
let n = 0; const ok = (s) => { n++; console.log('ok  ', s); };

async function runBlink({ delay, observe, seconds, warm = true }) {
  const emu = await createPinEmu({ simDir, board: 'esp32c3' });
  if (warm) emu.warmUp();
  emu.loadApp(blinkApp(2, delay)); emu.boot(); if (observe) emu.observe(true);
  const slice = emu.hz * 0.005, slices = [];
  const t0 = ms(); let edges = 0;
  while (emu.cycles() < emu.hz * seconds) { const a = ms(); emu.run(slice); const b = ms(); edges += emu.takeEvents().length; slices.push(b - a); }
  const wall = ms() - t0; emu.dispose();
  return { wall, rtf: (seconds * 1000) / wall, edges, slices };
}

// 1. warm-up: the first 5 ms frame must not be far slower than steady state
{
  const r = await runBlink({ delay: 1000, observe: true, seconds: 0.1 });
  const steady = med(r.slices.slice(3));
  assert.ok(r.slices[0] <= steady * 2.5, `first slice ${r.slices[0].toFixed(1)} ms vs steady ${steady.toFixed(1)} ms`);
  ok(`warm-up: first 5 ms frame ${r.slices[0].toFixed(1)} ms vs steady ${steady.toFixed(1)} ms (was ~48 ms cold)`);
}
// 2. edge logging overhead at a fast toggle (80 kHz class): observe on vs off, best of 3
{
  const best = async (observe) => Math.min(...[await runBlink({ delay: 1000, observe, seconds: 0.2 }), await runBlink({ delay: 1000, observe, seconds: 0.2 }), await runBlink({ delay: 1000, observe, seconds: 0.2 })].map((r) => r.wall));
  const off = await best(false), on = await best(true);
  assert.ok(on / off <= 1.3, `observe overhead ${(on / off).toFixed(2)}x`);
  ok(`edge logging overhead at ~80 kHz toggling: ${(on / off).toFixed(2)}x (on ${on.toFixed(0)} ms vs off ${off.toFixed(0)} ms per 200 ms emulated)`);
}
// 3. busy-wait 1 kHz blink: report against the 1x target
{
  const r = await runBlink({ delay: 40000, observe: true, seconds: 0.5 });
  const status = r.rtf >= 1 ? 'MEETS 1x target' : 'BELOW 1x target (core interpreter bound, see known-gaps)';
  assert.ok(r.rtf > 0.15, `rtf ${r.rtf}`);
  ok(`1 kHz busy-wait blink on C3: ${r.rtf.toFixed(2)}x real time (${(160e6 * 0.5 / 1e6 / (r.wall / 1000)).toFixed(0)} M cycles/s), ${r.edges} edges: ${status}`);
}
// 4. idle-heavy: real IDF hello_world on the C3 (sleeps in WFI between ticks), pins observed
{
  const fw = join(simDir, 'web', 'wasm', 'fw'), m = JSON.parse(readFileSync(join(fw, 'c3-hello.json'), 'utf8'));
  const emu = await createPinEmu({ simDir, board: m.board, flashMb: m.flash_mb, psramMb: m.psram_mb });
  emu.warmUp(m.board);
  emu.bootManifest(m, (rel) => readFileSync(join(fw, rel))); emu.observe(true);
  const secs = 1.5, t0 = ms();
  while (emu.cycles() < emu.hz * secs) { emu.run(emu.hz * 0.005); emu.takeEvents(); }
  const rtf = secs * 1000 / (ms() - t0); emu.dispose();
  assert.ok(rtf >= 1, `idle-heavy RTF ${rtf}`);
  ok(`idle-heavy IDF hello_world on C3, pins observed: ${rtf.toFixed(2)}x real time`);
}
console.log(`\n${n} perf checks passed`);
