// Sketch-controlled sizes must be capped: one hostile or mistaken call must not hang or exhaust the tab.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { capCount, cleanMs } from '../simulation/caps';
import { Gfx } from '../simulation/devices/gfx';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function project(kind: string, code: string, wired = true): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [{ id: 'dev', kind, x: 300, y: 0 }, { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
    wires: [
      ...(wired ? [w('w1', ['uno', 'A4'], ['dev', 'SDA']), w('w2', ['uno', 'A5'], ['dev', 'SCL'])] : []),
      w('w3', ['v5', 'OUT'], ['dev', 'VCC']), w('w4', ['gnd', 'GND'], ['dev', 'GND']),
    ],
  };
}
/** A 32-bit-int board, where sprintf with %f and int sizes behave like the ESP32. */
const espRun = (code: string, trim = true) => {
  const p: TcsProject = {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [],
  };
  const e = new SimulationEngine(p);
  for (let i = 0; i < 5; i++) e.step(20);
  const log = e.getSerialLogs().esp ?? '';
  return (trim ? log.trim() : log).split(/\r?\n/);
};
const run = (p: TcsProject, ms = 200) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return { e, serial: (e.getSerialLogs().uno ?? '').trim().split(/\r?\n/) };
};

describe('capCount / cleanMs', () => {
  it('clamps to 0..max and turns NaN into 0', () => {
    expect(capCount(1e9, 256)).toBe(256);
    expect(capCount(Infinity, 256)).toBe(256);
    expect(capCount(-Infinity, 256)).toBe(0);
    expect(capCount(NaN, 256)).toBe(0);
    expect(capCount(-5, 256)).toBe(0);
    expect(capCount(7.9, 256)).toBe(7);
    expect(capCount(256, 256)).toBe(256);
    expect(capCount(257, 256)).toBe(256);
  });
  it('cleanMs keeps finite values and turns NaN into 1 ms', () => {
    expect(cleanMs(NaN)).toBe(1);
    expect(cleanMs(Infinity)).toBe(1);
    expect(cleanMs(250)).toBe(250);
  });
});

describe('Wire.requestFrom count: 256 hard ceiling, then the board RX buffer (32 AVR, 128 ESP32)', () => {
  const code = (n: string) => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Serial.println(Wire.requestFrom(0x68, ${n})); }
void loop() {}`;
  const unoGot = (n: string, wired = true) => run(project('mpu6050', code(n), wired), 100).serial[0];
  const espGot = (n: string) => {
    const p = project('mpu6050', code(n));
    p.activeBoardId = 'esp'; p.boards = [{ ...p.boards[0], id: 'esp', boardKind: 'esp32-s3', serialBaudRate: 115200 }];
    p.fileGroups = { g: p.fileGroups.g };
    p.wires = [w('w1', ['esp', 'GPIO8'], ['dev', 'SDA']), w('w2', ['esp', 'GPIO9'], ['dev', 'SCL']), w('w3', ['v5', 'OUT'], ['dev', 'VCC']), w('w4', ['gnd', 'GND'], ['dev', 'GND'])];
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(20);
    return (e.getSerialLogs().esp ?? '').trim().split(/\r?\n/)[0];
  };
  it('AVR (Uno): 1e9, 100000*100000, 256 and 257 give 32; -5 gives 0; 10 gives 10; 32 gives 32', () => {
    for (const n of ['1000000000', '100000 * 100000', '256', '257', '33', '32']) expect(unoGot(n)).toBe('32');
    expect(unoGot('-5')).toBe('0');
    expect(unoGot('10')).toBe('10');
  });
  it('ESP32: 1e9, 257, 129 and 128 give 128; 10 gives 10; -5 gives 0', () => {
    for (const n of ['1000000000', '257', '129', '128']) expect(espGot(n)).toBe('128');
    expect(espGot('10')).toBe('10');
    expect(espGot('-5')).toBe('0');
  });
  it('the 256 ceiling holds on its own (the board clamp sits below it): capCount(1e9, 256) = 256, NaN = 0', () => {
    expect(capCount(1e9, 256)).toBe(256);
    expect(capCount(NaN, 256)).toBe(0);
  });
  it('no device answering (SDA and SCL unwired): any count returns 0 quickly', () => {
    expect(unoGot('1000000000', false)).toBe('0');
  });
});

describe('drawing and formatting sizes are bounded', () => {
  it('Gfx constructor clamps the surface to 1..1024 per side', () => {
    expect(new Gfx(1e9, 1e9).width).toBe(1024);
    expect(new Gfx(1e9, 1e9).height).toBe(1024);
    expect(new Gfx(NaN, -4).width).toBe(1);
    expect(new Gfx(NaN, -4).height).toBe(1);
    expect(new Gfx(128, 64).px.length).toBe(128 * 64);
  });
  it('huge shapes finish quickly and stay clipped to the surface', () => {
    const g = new Gfx(128, 64);
    const t = Date.now();
    g.fillRect(-1e9, -1e9, 3e9, 3e9, 1);
    g.drawFastHLine(-1e9, 5, 3e9, 1);
    g.drawFastVLine(5, -1e9, 3e9, 1);
    g.drawBitmap(-1e9, -1e9, [255], 3e9, 3e9, 1);
    g.fillCircle(64, 32, 1e9, 1);
    g.drawCircle(64, 32, 1e9, 1);
    g.drawLine(-1e9, 0, 1e9, 63, 1);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(g.px.length).toBe(128 * 64);
    expect(g.px[0]).toBe(1);
  });
  it('clipped fillRect still draws the visible part exactly', () => {
    const g = new Gfx(16, 8);
    g.fillRect(-2, -1, 5, 3, 1); // visible: x 0..2, y 0..1
    const on = [...g.px].map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
    expect(on).toEqual([0, 1, 2, 16, 17, 18]);
  });
  it('printf width and precision are capped (no giant strings)', () => {
    const { serial } = run(project('mpu6050', `void setup() { Serial.begin(9600); char b[16]; sprintf(b, "%999999999d|%.999999999f", 5, 1.5); Serial.println(sizeof(b)); Serial.println("ok"); }
void loop() {}`, false), 100);
    expect(serial).toContain('ok');
  });
  it('printf output length is bounded: %d at width 256, then "|", then 1.5 at precision 99', () => {
    const serial = espRun(`void setup() { Serial.begin(115200); int n = printf("%999999999d|%.999999999f", 5, 1.5); Serial.println(); Serial.println(n); }
void loop() {}`, false);
    expect(serial[0].length).toBe(256 + 1 + 1 + 1 + 99); // "5" right-aligned in 256, "|", "1." + 99 digits
    expect(serial[1]).toBe(String(256 + 1 + 1 + 1 + 99));
  });
  it('memset with a length far beyond the destination fails fast, before any allocation, and writes nothing', () => {
    const serial = espRun(`void setup() { Serial.begin(115200); int a[4] = {1,2,3,4}; memset(a, 0, 1000000000); Serial.println(a[0]); memset(a, 0, -1); Serial.println(a[3]); memset(a, 0, 17); Serial.println(a[1]); memset(a, 0, 16); Serial.println(a[3]); }
void loop() {}`);
    expect(serial.slice(0, 4)).toEqual(['1', '4', '2', '0']);
  });
  it('esp-style i2c_master_read_from_device with n = 1e9 completes and does not grow the caller buffer', () => {
    const { serial } = run(project('mpu6050', `#include <Wire.h>
uint8_t buf[8];
void setup() { Serial.begin(9600); Wire.begin(); i2c_master_read_from_device(0, 0x68, buf, 1000000000, 0); Serial.println(sizeof(buf)); }
void loop() {}`), 100);
    expect(serial[0]).toBe('8');
  });
  it('the bus read behind it is capped at 4096 bytes and the I2S read at 65536 words', () => {
    const { e } = run(project('mpu6050', `#include <Wire.h>
uint8_t buf[8]; uint8_t pcm[8]; size_t got;
void setup() { Wire.begin(); i2c_master_read_from_device(0, 0x68, buf, 1000000000, 0); i2s_read(0, pcm, 1000000000, &got, 0); }
void loop() {}`), 100);
    const text = e.getProtocolEvents().map((ev) => ev.summary).join('\n');
    expect(text).toContain('×4096');
    expect(text).not.toMatch(/×(4097|5000|1000000000)/);
    expect(text).toContain('I2S RX 65536 words');
  });
  it('delay(NaN) does not spin the task: the loop still advances time', () => {
    const { serial } = run(project('mpu6050', `int n = 0;
void setup() { Serial.begin(9600); }
void loop() { n++; Serial.println(n); delay(0.0/0.0); }`, false), 100);
    expect(serial.length).toBeLessThan(200);
  });
});
