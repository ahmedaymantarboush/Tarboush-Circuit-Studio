// Real compiled firmware: a no_std Rust blink (fixtures/rust-blink) built for riscv32imc, wrapped as an ESP app image,
// run on the C3 emulator. Needs rustup with target riscv32imc-unknown-none-elf + llvm-tools; FAILS (never skips) without them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createPinEmu } from './pins/esp32-pins.mjs';
import { espImage } from './pins/rv32.mjs';
import { Esp32PinRunner } from './pins/pinBridge.mjs';

const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('FAIL: ESP32SIM_DIR not set'); process.exit(1); }
execFileSync('sh', ['fixtures/rust-blink/build.sh'], { stdio: 'inherit' });
const raw = readFileSync('fixtures/rust-blink/target/blink.bin');
assert.ok(raw.length > 16 && raw.length < 4096 && raw.length % 4 === 0, `blink.bin size ${raw.length}`);
const words = []; for (let i = 0; i < raw.length; i += 4) words.push(raw.readUInt32LE(i));
const img = espImage(words, 0x40380000);

const HZ = 160e6;
let emu = await createPinEmu({ simDir, board: 'esp32c3' });
emu.loadApp(img); emu.boot(); emu.observe(true);
emu.run(HZ / 100);                                         // 10 ms emulated
const ev = emu.takeEvents().filter((e) => e.pin === 2);
assert.ok(ev.length >= 20, `edges ${ev.length}`);
for (let k = 1; k < ev.length; k++) assert.notEqual(ev[k].level, ev[k - 1].level);
const ups = ev.filter((e) => e.level === 1).map((e) => e.cycle), per = ups.slice(1).map((c, k) => c - ups[k]);
const mean = per.reduce((a, b) => a + b, 0) / per.length;
assert.ok(mean > 500 && Math.max(...per) - Math.min(...per) <= 512, `period mean ${mean} spread ${Math.max(...per) - Math.min(...per)}`);
assert.ok(emu.gpioState(2).oe, 'firmware enabled the output');
console.log(`ok   compiled Rust blink: ${ev.length} alternating edges in 10 ms emulated, mean period ${mean.toFixed(0)} cycles (${(mean / HZ * 1e6).toFixed(1)} us), image ${img.length} bytes`);
emu.dispose();
emu = await createPinEmu({ simDir, board: 'esp32c3' });
emu.loadApp(img); emu.boot();
const r = new Esp32PinRunner({ emu, boardId: 'c3', outputPins: [2], readPinVoltage: () => 0 });
r.step(5);
const d = r.getPinDrives()['c3:GPIO2'];
assert.equal(d.mode, 'pwm'); assert.ok(Math.abs(d.pwmDuty - 0.5) < 0.1, `duty ${d.pwmDuty}`);
console.log(`ok   runner on compiled firmware: GPIO2 reported pwm, duty ${d.pwmDuty.toFixed(2)}`);
r.dispose();
