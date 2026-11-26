// Servo read/attached/detach/writeMicroseconds. Sources opened: arduino-libraries/Servo src/avr/Servo.cpp and Servo.h (MIN 544, MAX 2400,
// write(): values below 544 are degrees else microseconds; read() = map(readMicroseconds() + 1, min, max, 0, 180)) and madhephaestus/ESP32Servo
// ESP32Servo.cpp/.h (write() threshold 500, attach clamps min/max to 500..2500, read() = map(us, min, max, 0, 180), 0 when detached).
// ESP32Servo rounds the pulse to timer ticks (width 10); that rounding is NOT modelled (UNVERIFIED off-by-one on read()).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Servo check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `#include <Servo.h>\nServo sv;\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const P = (s: string) => `Serial.println(${s}); `;

describe('Servo on AVR (arduino-libraries/Servo)', () => {
  it('write(angle) maps 0..180 to 544..2400 us and read() gives the angle back', () => {
    const r = run('arduino-uno', `sv.attach(9); sv.write(90); ${P('sv.read()')} ${P('sv.readMicroseconds()')} sv.write(0); ${P('sv.read()')} ${P('sv.readMicroseconds()')} sv.write(180); ${P('sv.read()')} ${P('sv.readMicroseconds()')}`);
    expect(r.out).toEqual(['90', '1472', '0', '544', '180', '2400']);
    expect(r.notices).toEqual([]);
  });
  it('angles outside 0..180 clamp, values from 544 up are microseconds', () => {
    const r = run('arduino-uno', `sv.attach(9); sv.write(200); ${P('sv.readMicroseconds()')} sv.write(-5); ${P('sv.readMicroseconds()')} sv.write(1500); ${P('sv.readMicroseconds()')} ${P('sv.read()')} sv.write(544); ${P('sv.readMicroseconds()')} sv.write(543); ${P('sv.readMicroseconds()')}`);
    expect(r.out).toEqual(['2400', '544', '1500', '92', '544', '2400']);
  });
  it('writeMicroseconds clamps to the pulse limits', () => {
    const r = run('arduino-uno', `sv.attach(9); sv.writeMicroseconds(3000); ${P('sv.readMicroseconds()')} sv.writeMicroseconds(100); ${P('sv.readMicroseconds()')} sv.writeMicroseconds(1000); ${P('sv.readMicroseconds()')} ${P('sv.read()')}`);
    expect(r.out).toEqual(['2400', '544', '1000', '44']);
  });
  it('attach(pin, min, max) moves the limits (4 us resolution, as in the library)', () => {
    const r = run('arduino-uno', `sv.attach(9, 1000, 2000); sv.write(90); ${P('sv.readMicroseconds()')} ${P('sv.read()')} sv.write(0); ${P('sv.readMicroseconds()')} sv.write(180); ${P('sv.readMicroseconds()')} sv.writeMicroseconds(500); ${P('sv.readMicroseconds()')}`);
    expect(r.out).toEqual(['1500', '90', '1000', '2000', '1000']);
  });
  it('min and max keep the library 4 us resolution and an int8_t wrap (a min of 1001 acts as 1000, 2001 as 2004, -300 wraps to 724)', () => {
    const r = run('arduino-uno', `sv.attach(9, 1001, 2001); sv.write(0); ${P('sv.readMicroseconds()')} sv.write(180); ${P('sv.readMicroseconds()')} sv.attach(9, -300, 2400); sv.write(0); ${P('sv.readMicroseconds()')}`);
    expect(r.out).toEqual(['1000', '2004', '724']);
  });
  it('right after attach the library reports its default 1500 us pulse (+2 trim): read gives 93', () => {
    const r = run('arduino-uno', `sv.attach(9); ${P('sv.readMicroseconds()')} ${P('sv.read()')}`);
    expect(r.out).toEqual(['1502', '93']);
  });
  it('attached() and detach()', () => {
    const r = run('arduino-uno', `${P('sv.attached()')} sv.attach(9); ${P('sv.attached()')} sv.detach(); ${P('sv.attached()')} sv.attach(9); ${P('sv.attached()')}`);
    expect(r.out).toEqual(['0', '1', '0', '1']);
    expect(r.notices).toEqual([]);
  });
});

describe('Servo on ESP32 (ESP32Servo)', () => {
  it('write(angle), write(us) with the 500 us threshold, clamped attach limits', () => {
    const r = run('esp32-s3', `sv.attach(9); sv.write(90); ${P('sv.readMicroseconds()')} ${P('sv.read()')} sv.write(499); ${P('sv.readMicroseconds()')} sv.write(500); ${P('sv.readMicroseconds()')} sv.write(1500); ${P('sv.readMicroseconds()')}`);
    expect(r.out).toEqual(['1472', '90', '2400', '544', '1500']);
    const w = run('esp32-s3', `sv.attach(9, 400, 3000); sv.writeMicroseconds(450); ${P('sv.readMicroseconds()')} sv.writeMicroseconds(2900); ${P('sv.readMicroseconds()')}`);
    expect(w.out).toEqual(['500', '2500']);
  });
  it('a detached servo ignores writes and reads 0; attached() and detach() work', () => {
    const r = run('esp32-s3', `sv.write(90); ${P('sv.readMicroseconds()')} ${P('sv.read()')} ${P('sv.attached()')} sv.attach(9); ${P('sv.attached()')} sv.write(90); sv.detach(); ${P('sv.attached()')} ${P('sv.readMicroseconds()')} ${P('sv.read()')}`);
    expect(r.out).toEqual(['0', '0', '0', '1', '0', '0', '0']);
  });
  it('a write before attach is ignored, so read() right after attach is still loud', () => {
    const r = run('esp32-s3', `sv.write(90); sv.attach(9); ${P('sv.read()')}`);
    expect(r.notices.filter((x) => /Servo/.test(x)).length).toBe(1);
  });
  it('read() before the first write is loud (it depends on the timer width, not modelled)', () => {
    const r = run('esp32-s3', `sv.attach(9); ${P('sv.read()')}`);
    expect(r.notices.filter((x) => /Servo/.test(x)).length).toBe(1);
  });
});
