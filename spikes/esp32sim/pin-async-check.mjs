// Async pin message layer: AsyncPinRunner (main-thread proxy, BoardRunner-shaped) <-> a real worker_threads Worker running the emulator.
// Tests the contract that simulationEngine.step() stays synchronous: step() never waits, getPinDrives() is cached, one frame of latency,
// back-pressure coalesces dt. Node worker_threads here; the browser/Electron Worker uses the same core + proxy (not yet run in Electron).
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { AsyncPinRunner } from './pins/asyncPinRunner.mjs';
import { blinkApp, mirrorApp } from './pins/rv32.mjs';

const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('FAIL: ESP32SIM_DIR not set'); process.exit(1); }
let n = 0; const ok = (s) => { n++; console.log('ok  ', s); };
const HZ = 160e6;
const mkPort = () => {
  const w = new Worker(new URL('./pins/node-pin-worker.mjs', import.meta.url), { workerData: { simDir } });
  return { w, port: { postMessage: (m) => w.postMessage(m), set onmessage(f) { w.on('message', f); }, set onerror(f) { w.on('error', f); }, terminate: () => w.terminate() } };
};

{ // latency + drives
  const { port } = mkPort();
  const r = new AsyncPinRunner({ port, boardId: 'c3', board: 'esp32c3', app: blinkApp(2, 1000), outputPins: [2], inputPins: [], readPinVoltage: () => 0 });
  await r.ready();
  r.step(5);
  assert.deepEqual(r.getPinDrives(), {}, 'step() returns at once; the drives of this frame are not there yet (one frame of latency)');
  await r.flush();
  const d = r.getPinDrives()['c3:GPIO2'];
  assert.equal(d.mode, 'pwm'); assert.ok(Math.abs(d.pwmDuty - 0.5) < 0.05);
  const s = r.stats(); assert.equal(s.framesApplied, 1); assert.ok(Math.abs(s.emulatedMs - 5) < 0.01); assert.ok(s.rtf > 0);
  ok(`one frame of latency, then pwm drive arrives (emulated ${s.emulatedMs.toFixed(2)} ms, real-time factor ${s.rtf.toFixed(1)}x)`);
  await r.dispose();
}
{ // back-pressure coalescing, nothing lost
  const { port } = mkPort();
  const r = new AsyncPinRunner({ port, boardId: 'c3', board: 'esp32c3', app: blinkApp(2, 1000), outputPins: [2], readPinVoltage: () => 0 });
  await r.ready();
  for (let i = 0; i < 50; i++) r.step(1);
  assert.equal(r.stats().messagesSent, 1, 'only one advance in flight; the rest accumulate');
  await r.flush();
  const s = r.stats();
  assert.ok(s.messagesSent <= 3, `coalesced: ${s.messagesSent} advances for 50 steps`);
  assert.ok(Math.abs(s.emulatedMs - 50) < 0.01 && s.droppedMs === 0, `emulated ${s.emulatedMs} dropped ${s.droppedMs}`);
  ok(`back-pressure: 50 x 1 ms steps became ${s.messagesSent} advances, all 50 ms emulated, none dropped`);
  await r.dispose();
}
{ // bounded queue: lag is reported, not hidden
  const { port } = mkPort();
  const r = new AsyncPinRunner({ port, boardId: 'c3', board: 'esp32c3', app: blinkApp(2, 1000), outputPins: [2], readPinVoltage: () => 0, maxQueuedMs: 10 });
  await r.ready();
  for (let i = 0; i < 50; i++) r.step(1);
  await r.flush();
  const s = r.stats();
  assert.ok(s.droppedMs >= 30, `dropped ${s.droppedMs}`);
  assert.ok(Math.abs(s.emulatedMs + s.droppedMs - 50) < 0.01, 'emulated + dropped accounts for all requested time');
  ok(`bounded queue: ${s.droppedMs.toFixed(0)} ms dropped and reported (emulated ${s.emulatedMs.toFixed(0)} ms): sim time lags instead of blocking`);
  await r.dispose();
}
{ // solver volts reach firmware input via the worker
  const { port } = mkPort();
  let v3 = 0;
  const r = new AsyncPinRunner({ port, boardId: 'c3', board: 'esp32c3', app: mirrorApp(3, 4), outputPins: [4], inputPins: [3], readPinVoltage: (p) => (p === 3 ? v3 : 0) });
  await r.ready();
  r.step(1); await r.flush();
  assert.equal(r.getPinDrives()['c3:GPIO4'].digitalHigh, false);
  v3 = 3.3; r.step(1); await r.flush();          // volts sampled when the frame is sent, applied inside the worker
  assert.equal(r.getPinDrives()['c3:GPIO4'].digitalHigh, true);
  v3 = 0; r.step(1); await r.flush();
  assert.equal(r.getPinDrives()['c3:GPIO4'].digitalHigh, false);
  ok('solver voltage -> worker -> firmware -> cached drive, hysteresis path through IPC');
  await r.dispose();
}
{ // errors surface
  const { port } = mkPort();
  const r = new AsyncPinRunner({ port, boardId: 'c3', board: 'no-such-board', app: new Uint8Array(4), outputPins: [2], readPinVoltage: () => 0 });
  await assert.rejects(r.ready(), /./);
  await r.dispose();
  ok('init failure rejects ready() with the worker error');
}
console.log(`\n${n} async pin-layer checks passed`);
process.exit(0);
