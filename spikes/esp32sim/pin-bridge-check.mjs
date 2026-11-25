// Pin bridge gate: pure mapping checks, then the real esp32sim WASM (patched ABI) running hand-assembled C3 apps.
// Not named *.test.* on purpose: the repo's vitest globs must not pick this up.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { VIH_FRAC, VIL_FRAC, pinKey, voltsToLogic, driveFromPin, dutyFromEdges, voltsToAdcRaw, Esp32PinRunner } from './pins/pinBridge.mjs';
import { createPinEmu } from './pins/esp32-pins.mjs';
import { blinkApp, mirrorApp } from './pins/rv32.mjs';

const simDir = process.env.ESP32SIM_DIR || join(process.cwd(), '.esp32sim-src');
let n = 0;
const ok = (name) => { n++; console.log('ok  ', name); };

// ---- pure ----
assert.equal(pinKey('uno', 5), 'uno:GPIO5'); ok('pinKey');
assert.equal(voltsToLogic(3.3, false), true);
assert.equal(voltsToLogic(0.2, true), false);
assert.equal(voltsToLogic(1.65, true), true, 'mid-band holds previous level (high)');
assert.equal(voltsToLogic(1.65, false), false, 'mid-band holds previous level (low)');
assert.equal(VIH_FRAC, 0.75); assert.equal(VIL_FRAC, 0.25); // ESP32-S3 datasheet DC table (cited in pinBridge.mjs)
assert.equal(voltsToLogic(2.0, false, 5.0), false, 'thresholds scale with VDD');
ok('voltsToLogic hysteresis');
assert.deepEqual(driveFromPin({ valid: true, out: true, oe: true, pu: false, pd: false }), { mode: 'output', digitalHigh: true, pwmDuty: 1 });
assert.deepEqual(driveFromPin({ valid: true, out: false, oe: true, pu: false, pd: false }), { mode: 'output', digitalHigh: false, pwmDuty: 0 });
assert.equal(driveFromPin({ valid: true, out: false, oe: false, pu: true, pd: false }).mode, 'input_pullup');
assert.equal(driveFromPin({ valid: true, out: false, oe: false, pu: false, pd: false }).mode, 'input');
const pwm = driveFromPin({ valid: true, out: false, oe: true, pu: false, pd: false }, { hz: 5000, duty: 16384 });
assert.equal(pwm.mode, 'pwm'); assert.ok(Math.abs(pwm.pwmDuty - 0.25) < 1e-3);
assert.equal(driveFromPin({ valid: false }), undefined);
ok('driveFromPin');
// 25 % high: up at 0, down at 25, up at 100, window ends at 200
assert.ok(Math.abs(dutyFromEdges([{ cycle: 0, level: 1 }, { cycle: 25, level: 0 }, { cycle: 100, level: 1 }, { cycle: 125, level: 0 }], 0, 200, false) - 0.25) < 1e-9);
assert.equal(dutyFromEdges([], 0, 100, true), 1);
assert.equal(dutyFromEdges([], 0, 100, false), 0);
ok('dutyFromEdges');
assert.equal(voltsToAdcRaw(0, 3.3), 0); assert.equal(voltsToAdcRaw(3.3, 3.3), 4095); assert.equal(voltsToAdcRaw(9, 3.3), 4095); assert.ok(Math.abs(voltsToAdcRaw(1.65, 3.3) - 2048) <= 1);
ok('voltsToAdcRaw (linear approximation)');

// ---- real emulator ----
const HZ = 160e6;
{ // blink
  const emu = await createPinEmu({ simDir, board: 'esp32c3' });
  emu.loadApp(blinkApp(2, 1000)); emu.boot(); emu.observe(true);
  emu.run(400_000);
  const ev = emu.takeEvents().filter((e) => e.pin === 2);
  assert.ok(ev.length >= 8, `edges: ${ev.length}`);
  for (let k = 1; k < ev.length; k++) assert.notEqual(ev[k].level, ev[k - 1].level, 'edges alternate');
  const ups = ev.filter((e) => e.level === 1).map((e) => e.cycle), periods = ups.slice(1).map((c, k) => c - ups[k]);
  assert.ok(periods.length >= 3 && periods.every((p) => p >= 3500 && p <= 9000), `period ${periods}`);
  // edge cycles are quantised to the 256-cycle scheduler quantum, so single periods wobble by up to 256; the mean must match the loop (2 x 1000 x 2 insns = 4000)
  const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
  assert.ok(Math.max(...periods) - Math.min(...periods) <= 256 && Math.abs(mean - 4000) <= 80, `mean period ${mean}`);
  const st = emu.gpioState(2); assert.ok(st.valid && st.oe);
  assert.equal(emu.pwm(2), null, 'plain GPIO is not hardware PWM');
  ok(`emulator blink: ${ev.length} alternating edges, period ${periods[0]} cycles (${(periods[0] / HZ * 1e6).toFixed(1)} us)`);
  emu.dispose();
}
{ // mirror (input path round-trip)
  const emu = await createPinEmu({ simDir, board: 'esp32c3' });
  emu.loadApp(mirrorApp(3, 4)); emu.boot(); emu.observe(true); emu.setInput(3, false); // undriven pad level is chip-defined, so start from a driven low
  emu.run(20_000);
  assert.equal(emu.gpioState(4).out, false);
  emu.setInput(3, true); emu.run(20_000);
  assert.equal(emu.gpioState(4).out, true, 'pin 3 high -> pin 4 high');
  emu.setInput(3, false); emu.run(20_000);
  assert.equal(emu.gpioState(4).out, false, 'pin 3 low -> pin 4 low');
  const ev = emu.takeEvents();
  assert.ok(ev.some((e) => e.pin === 4 && e.level === 1) && ev.some((e) => e.pin === 3 && e.level === 1), 'edge log has both the input and the output edge');
  assert.equal(emu.setAdcRaw(2, 2048), true); assert.equal(emu.setAdcRaw(2, 5000), false); assert.equal(emu.setAdcRaw(15, 100), false);
  ok('emulator mirror: input driven from outside reaches firmware and comes back as an output edge; ADC set accepts/rejects');
  emu.dispose();
}
{ // runner (BoardRunner-shaped)
  const emu = await createPinEmu({ simDir, board: 'esp32c3' });
  emu.loadApp(blinkApp(2, 1000)); emu.boot();
  let v3 = 0;
  const runner = new Esp32PinRunner({ emu, boardId: 'c3', outputPins: [2], inputPins: [3], vdd: 3.3, readPinVoltage: (pin) => (pin === 3 ? v3 : 0) });
  runner.step(5);
  const d = runner.getPinDrives();
  assert.equal(d['c3:GPIO2'].mode, 'pwm'); assert.ok(Math.abs(d['c3:GPIO2'].pwmDuty - 0.5) < 0.05, `duty ${d['c3:GPIO2'].pwmDuty}`);
  assert.equal(d['c3:GPIO3'].mode, 'input');
  assert.ok(runner.stats().cycles >= 5 * HZ / 1000 * 0.99, 'ran about 5 ms of emulated time');
  runner.dispose();
  const emu2 = await createPinEmu({ simDir, board: 'esp32c3' });
  emu2.loadApp(mirrorApp(3, 4)); emu2.boot();
  const r2 = new Esp32PinRunner({ emu: emu2, boardId: 'c3', outputPins: [4], inputPins: [3], vdd: 3.3, readPinVoltage: (pin) => (pin === 3 ? v3 : 0) });
  r2.step(1); assert.equal(r2.getPinDrives()['c3:GPIO4'].digitalHigh, false);
  v3 = 3.3; r2.step(1); assert.equal(r2.getPinDrives()['c3:GPIO4'].digitalHigh, true, 'solver volts -> logic -> firmware -> output');
  v3 = 1.65; r2.step(1); assert.equal(r2.getPinDrives()['c3:GPIO4'].digitalHigh, true, 'hysteresis holds');
  v3 = 0.1; r2.step(1); assert.equal(r2.getPinDrives()['c3:GPIO4'].digitalHigh, false);
  r2.dispose();
  ok('Esp32PinRunner: bit-banged pin reported as pwm ~50 %, solver voltage drives firmware input with hysteresis');
}
console.log(`\n${n} pin-bridge checks passed`);
