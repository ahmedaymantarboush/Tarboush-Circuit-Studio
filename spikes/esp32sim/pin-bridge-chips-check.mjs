// Pin ABI on the S3 and the classic ESP32 with the real shipped IDF hello_world (ROM + bootloader + app), not fixtures.
// Not named *.test.* so vitest ignores it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPinEmu } from './pins/esp32-pins.mjs';

const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('FAIL: ESP32SIM_DIR not set'); process.exit(1); }
const fw = join(simDir, 'web', 'wasm', 'fw');
const own = new URL('./worker/manifests/', import.meta.url);
const load = (name) => { try { return JSON.parse(readFileSync(new URL(`${name}.json`, own), 'utf8')); } catch { return JSON.parse(readFileSync(join(fw, `${name}.json`), 'utf8')); } };
let n = 0; const ok = (s) => { n++; console.log('ok  ', s); };

const CHIPS = [
  { name: 'S3 hello', manifest: 'hello', txPin: 43, txPullUp: true, adcOk: 1, adcBad: 21, hasPin: 4, noPin: 63 },
  { name: 'classic hello', manifest: 'esp32-classic-hello', txPin: 1, adcOk: 34, adcBad: 21, hasPin: 4, noPin: 63 },
];
for (const c of CHIPS) {
  const m = load(c.manifest);
  const emu = await createPinEmu({ simDir, board: m.board, flashMb: m.flash_mb, psramMb: m.psram_mb, useJit: true });
  emu.bootManifest(m, (rel) => readFileSync(join(fw, rel)));
  emu.observe(true);
  emu.run(emu.hz * 1.2);                                   // 1.2 s emulated: ROM banner + app output
  const ev = emu.takeEvents();
  // Finding: the console UART is modelled per byte, not per pad, so serial traffic is NOT in the pad edge log.
  assert.equal(ev.filter((e) => e.pin === c.txPin).length, 0, `${c.name}: console UART TX pad ${c.txPin} produces no pad edges (byte-level model)`);
  // Real firmware's IO_MUX setup is visible on the S3 (pull-up on UART0 TX). Classic reports none on pad 1: not asserted, unexplained.
  if (c.txPullUp) assert.equal(emu.gpioState(c.txPin).pu, true, `${c.name}: IDF set pull-up on pad ${c.txPin}`);
  assert.ok(emu.gpioState(c.hasPin).valid, `${c.name}: pad ${c.hasPin} exists`);
  assert.ok(!emu.gpioState(c.noPin).valid, `${c.name}: pad ${c.noPin} does not exist`);
  emu.setInput(c.hasPin, true); emu.run(1000);
  assert.ok((emu.inputMask() >> BigInt(c.hasPin)) & 1n, `${c.name}: input level visible in the pad input mask`);
  emu.setInput(c.hasPin, false); emu.run(1000);
  assert.equal((emu.inputMask() >> BigInt(c.hasPin)) & 1n, 0n);
  assert.equal(emu.setAdcRaw(c.adcOk, 1234), true, `${c.name}: ADC pad ${c.adcOk}`);
  assert.equal(emu.setAdcRaw(c.adcBad, 1234), false, `${c.name}: ${c.adcBad} is not an ADC pad`);
  if (c.manifest === 'hello') { // ESP-IDF GPIO doc: "45 physical GPIO pins (GPIO0 ~ GPIO21 and GPIO26 ~ GPIO48)"
    const have = []; for (let p = 0; p < 64; p++) if (emu.gpioState(p).valid) have.push(p);
    const want = [...Array(22).keys(), ...Array.from({ length: 23 }, (_, k) => 26 + k)];
    assert.deepEqual(have, want, `S3 existing pads ${have}`);
  }
  assert.equal(emu.logs.filter((l) => l.includes('panic')).length, 0);
  ok(`${c.name}: no pad edges from console UART${c.txPullUp ? ', IDF pull-up on TX pad visible' : ''}, input set/clear visible, pad validity${c.manifest === 'hello' ? ' (S3 pad set matches the IDF doc)' : ''} and ADC accept/reject`);
  emu.dispose();
}
console.log(`\n${n} chip pin checks passed`);
