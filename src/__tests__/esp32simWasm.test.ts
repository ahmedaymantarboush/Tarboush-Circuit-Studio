// Runs the real esp32sim WebAssembly engine when it is installed (npm run esp32sim:fetch).
// When it is not installed these tests are reported as SKIPPED with the reason: never silently green.
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain mjs helper
import { installStatus } from '../../scripts/esp32sim-lib.mjs';
import { createWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { Esp32Runner } from '../simulation/esp32sim/pinBridge';
import { blinkApp, mirrorApp } from './helpers/rv32';

const root = path.resolve(__dirname, '../..');
const pin = JSON.parse(fs.readFileSync(path.join(root, 'engines/esp32sim/pin.json'), 'utf8'));
const dest = process.env.ESP32SIM_DEST || path.join(root, 'desktop/vendor/esp32sim');
const st = installStatus(pin, dest);
const d = describeEngine('esp32simWasm', st.installed, `the installed engine (${st.reason})`, 'Run: npm run esp32sim:fetch');

const load = async (board = 'esp32c3') => {
  const { createJitHost } = await import(path.join(dest, 'jit.mjs'));
  return createWasmEmulator({ wasmBytes: fs.readFileSync(path.join(dest, 'esp32sim.wasm')), createJitHost, board, useJit: false });
};

d('real esp32sim engine (ESP32-C3 fixtures)', () => {
  it('blinks a pin with alternating edges at the loop period', async () => {
    const emu = await load();
    emu.loadApp(blinkApp(2, 1000));
    emu.boot();
    emu.observe(true);
    emu.run(400_000);
    const ev = emu.takeEvents().filter((e) => e.pin === 2);
    expect(ev.length).toBeGreaterThanOrEqual(8);
    for (let k = 1; k < ev.length; k++) expect(ev[k].level).not.toBe(ev[k - 1].level);
    const ups = ev.filter((e) => e.level).map((e) => e.cycle);
    const periods = ups.slice(1).map((c, k) => c - ups[k]);
    const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
    expect(Math.abs(mean - 4000)).toBeLessThan(80);
    expect(emu.gpioState(2)?.oe).toBe(true);
    emu.dispose?.();
  });
  it('mirrors an externally driven input back out', async () => {
    const emu = await load();
    emu.loadApp(mirrorApp(3, 4));
    emu.boot();
    emu.observe(true);
    emu.setInput(3, false);
    emu.run(20_000);
    expect(emu.gpioState(4)?.out).toBe(false);
    emu.setInput(3, true);
    emu.run(20_000);
    expect(emu.gpioState(4)?.out).toBe(true);
    emu.setInput(3, false);
    emu.run(20_000);
    expect(emu.gpioState(4)?.out).toBe(false);
    emu.dispose?.();
  });
  it('drives the runner: blinking output reports about 50% duty to the solver', async () => {
    const emu = await load();
    emu.loadApp(blinkApp(2, 1000));
    emu.boot();
    const r = new Esp32Runner({ emu, boardId: 'c3', outputPins: [2], inputPins: [3], readPinVoltage: () => 0 });
    r.step(5);
    const drive = r.getPinDrives()['c3:GPIO2'];
    expect(drive.mode).toBe('pwm');
    expect(drive.pwmDuty).toBeGreaterThan(0.45);
    expect(drive.pwmDuty).toBeLessThan(0.55);
    r.dispose();
  });
  it('rejects a wasm without the pin ABI with a clear message', async () => {
    await expect(createWasmEmulator({ wasmBytes: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]), createJitHost: () => ({ imports: {} }), board: 'esp32c3' })).rejects.toThrow();
  });
});
