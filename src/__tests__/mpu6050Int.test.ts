// MPU-6000/6050 interrupt registers (Register Map rev 4.2, RM-MPU-6000A-00, sections 4.2, 4.14, 4.15, 4.16, read on the mirror pages in docs/validation/mpu6050-gy521.md).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Mpu6050 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const src = () => ({ accelG: [0, 0, 1] as [number, number, number], gyroDps: [0, 0, 0] as [number, number, number], temperatureC: 24 });
const mk = (powered = true) => new Mpu6050(0x68, src, () => powered);
const wr = (d: Mpu6050, reg: number, v: number) => d.write([reg, v]);
const rd = (d: Mpu6050, reg: number, n = 1) => { d.write([reg]); return d.read(n); };
const wake = (d: Mpu6050) => wr(d, 0x6b, 0x00);

describe('INT registers and data-ready (device)', () => {
  it('reset values: INT_PIN_CFG, INT_ENABLE and INT_STATUS read 0; WHO_AM_I is 0x68', () => {
    const d = mk();
    expect(rd(d, 0x37, 3)).toEqual([0, 0, 0]);
    expect(rd(d, 0x75)).toEqual([0x68]);
  });
  it('INT_PIN_CFG and INT_ENABLE are writable; INT_STATUS (0x3A), the sensor registers (0x3B-0x48) and WHO_AM_I are read-only', () => {
    const d = mk(); wake(d);
    wr(d, 0x37, 0xa0); wr(d, 0x38, 0x01);
    expect(rd(d, 0x37)[0]).toBe(0xa0); expect(rd(d, 0x38)[0]).toBe(0x01);
    wr(d, 0x3a, 0xff); expect(rd(d, 0x3a)[0]).toBe(0);
    wr(d, 0x75, 0x00); expect(rd(d, 0x75)[0]).toBe(0x68);
    wr(d, 0x3d, 0x55); expect(rd(d, 0x3d)[0]).not.toBe(0x55);
  });
  it('no data-ready without DATA_RDY_EN, and none while asleep', () => {
    const d = mk(); d.tick(100); expect(rd(d, 0x3a)[0]).toBe(0);
    wake(d); d.tick(100); expect(rd(d, 0x3a)[0]).toBe(0);
    const s = mk(); wr(s, 0x38, 1); s.tick(100); expect(rd(s, 0x3a)[0]).toBe(0); // still asleep after reset
  });
  it('DATA_RDY_INT sets once a sample period passed: DLPF on (1 kHz), SMPLRT_DIV 99 gives 100 ms; 99 ms is too early', () => {
    const d = mk(); wake(d); wr(d, 0x1a, 0x03); wr(d, 0x19, 99); wr(d, 0x38, 1);
    d.tick(99); expect(d.intStatusBits()).toBe(0);
    d.tick(2); expect(rd(d, 0x3a)[0]).toBe(1);
  });
  it('DLPF off (DLPF_CFG 0 or 7) is an 8 kHz gyro rate: SMPLRT_DIV 7 gives 1 ms', () => {
    for (const cfg of [0, 7]) {
      const d = mk(); wake(d); wr(d, 0x1a, cfg); wr(d, 0x19, 7); wr(d, 0x38, 1);
      d.tick(0.9); expect(d.intStatusBits()).toBe(0);
      d.tick(0.2); expect(rd(d, 0x3a)[0]).toBe(1);
    }
  });
  it('reading INT_STATUS clears DATA_RDY_INT; it sets again after the next period', () => {
    const d = mk(); wake(d); wr(d, 0x1a, 3); wr(d, 0x19, 9); wr(d, 0x38, 1);
    d.tick(10); expect(rd(d, 0x3a)[0]).toBe(1);
    expect(rd(d, 0x3a)[0]).toBe(0);
    d.tick(10); expect(rd(d, 0x3a)[0]).toBe(1);
  });
  it('INT_RD_CLEAR=1: any read clears it; INT_RD_CLEAR=0: reading another register does not', () => {
    const a = mk(); wake(a); wr(a, 0x1a, 3); wr(a, 0x19, 9); wr(a, 0x38, 1); a.tick(10);
    rd(a, 0x75); expect(a.intStatusBits()).toBe(1);
    const b = mk(); wake(b); wr(b, 0x1a, 3); wr(b, 0x19, 9); wr(b, 0x38, 1); wr(b, 0x37, 0x10); b.tick(10);
    rd(b, 0x75); expect(b.intStatusBits()).toBe(0);
  });
  it('a huge or non-finite tick does not hang and still raises one data-ready', () => {
    const d = mk(); wake(d); wr(d, 0x1a, 3); wr(d, 0x19, 0); wr(d, 0x38, 1);
    d.tick(Number.NaN); d.tick(-5); expect(d.intStatusBits()).toBe(0);
    d.tick(1e15); expect(d.intStatusBits()).toBe(1);
  });
});

describe('INT pin level (device)', () => {
  const armed = (cfg: number) => { const d = mk(); wake(d); wr(d, 0x1a, 3); wr(d, 0x19, 9); wr(d, 0x37, cfg); wr(d, 0x38, 1); return d; };
  it('not driven at all until an interrupt source is enabled (saved projects keep a floating INT)', () => {
    const d = mk(); wake(d); expect(d.intPin()).toBe('released');
  });
  it('latched, active high, push-pull: low until data-ready, high until INT_STATUS is read', () => {
    const d = armed(0x20);
    expect(d.intPin()).toBe('low'); d.tick(10); expect(d.intPin()).toBe('high');
    rd(d, 0x3a); expect(d.intPin()).toBe('low');
  });
  it('latched, active low (INT_LEVEL=1), push-pull: high idle, low while pending', () => {
    const d = armed(0xa0);
    expect(d.intPin()).toBe('high'); d.tick(10); expect(d.intPin()).toBe('low');
  });
  it('open drain (INT_OPEN=1) with active low: released idle, pulls low while pending', () => {
    const d = armed(0xe0);
    expect(d.intPin()).toBe('released'); d.tick(10); expect(d.intPin()).toBe('low');
  });
  it('unlatched (LATCH_INT_EN=0) emits a 50 us pulse the frame-based solver cannot show: the pin stays at the idle level, the status bit still sets', () => {
    const d = armed(0x00); d.tick(10);
    expect(d.intPin()).toBe('low'); expect(d.intStatusBits()).toBe(1);
  });
  it('an unpowered chip releases the pin', () => {
    const d = new Mpu6050(0x68, src, () => false); expect(d.intPin()).toBe('released');
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, extra: TcsWire[] = []): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'm', kind: 'mpu6050-gy521', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['m', 'SDA']), w('2', ['uno', 'A5'], ['m', 'SCL']), w('3', ['v', 'OUT'], ['m', 'VCC']), w('4', ['gnd', 'GND'], ['m', 'GND']), ...extra],
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 600) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e; };

const SKETCH = `#include <Wire.h>
void w8(int r, int v) { Wire.beginTransmission(0x68); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
int r8(int r) { Wire.beginTransmission(0x68); Wire.write(r); Wire.endTransmission(false); Wire.requestFrom(0x68, 1); return Wire.read(); }
void setup() { Serial.begin(9600); pinMode(2, INPUT); Wire.begin();
  w8(0x6B, 0); w8(0x1A, 3); w8(0x19, 49); w8(0x37, 0x20); Serial.print("before="); Serial.println(digitalRead(2)); w8(0x38, 1); }
void loop() { Serial.print("int="); Serial.print(digitalRead(2)); Serial.print(" st="); Serial.println(r8(0x3A)); Serial.print("after="); Serial.println(digitalRead(2)); delay(200); }`;

describe('INT through the real engine (GY-521 INT wired to Uno D2)', () => {
  it('a sketch sees INT go high after data-ready (50 ms period) and drop after it reads INT_STATUS', () => {
    const log = run(rig(SKETCH, [w('5', ['m', 'INT'], ['uno', 'D2'])]), 900).getSerialLogs().uno ?? '';
    expect(log).toContain('before=0');
    expect(log).toMatch(/int=1 st=1/);
    expect(log).toMatch(/after=0/);
  });
  it('with INT not wired the sketch still reads status 1 over I2C (the pin is only a pin)', () => {
    const log = run(rig(SKETCH), 900).getSerialLogs().uno ?? '';
    expect(log).toMatch(/st=1/);
  });
  it('open drain, active low, with a 10 kohm pull-up to 3.3 V: D2 reads 1 while idle and 0 after data-ready', () => {
    const od = SKETCH.replace('w8(0x37, 0x20)', 'w8(0x37, 0xE0)');
    const p = rig(od, [w('5', ['m', 'INT'], ['uno', 'D2']), w('6', ['m', 'INT'], ['rp', 'A']), w('7', ['rp', 'B'], ['v', 'OUT'])]);
    p.components.push({ id: 'rp', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } } as never);
    const log = run(p, 900).getSerialLogs().uno ?? '';
    expect(log).toContain('before=1');
    expect(log).toMatch(/int=0 st=1/);
    expect(log).toMatch(/after=1/);
  });
  it('a sketch that never enables the interrupt leaves INT undriven: INT tied to the 3.3 V rail raises no short-circuit fault', () => {
    const idle = `#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission(); }\nvoid loop() { Serial.println("ok"); delay(100); }`;
    const e = run(rig(idle, [w('5', ['m', 'INT'], ['v', 'OUT'])]), 600);
    expect(e.getSerialLogs().uno ?? '').toContain('ok');
    expect((e as unknown as { latestTelemetry: { faults: Array<{ id: string }> } }).latestTelemetry.faults.filter((f) => f.id.startsWith('short') || f.id.includes('conflict'))).toEqual([]);
  });
  it('the INT net sits at the 3.3 V logic level when high and 0 V when low (solver node voltage)', () => {
    const lv = (code: string) => { const e = run(rig(code, [w('5', ['m', 'INT'], ['uno', 'D2'])]), 600); return (e as unknown as { latestTelemetry: { nodeVoltages: Record<string, number> } }).latestTelemetry.nodeVoltages['m:INT']; };
    const base = `#include <Wire.h>\nvoid w8(int r, int v) { Wire.beginTransmission(0x68); Wire.write(r); Wire.write(v); Wire.endTransmission(); }\nvoid setup() { Wire.begin(); w8(0x6B, 0); w8(0x1A, 3); w8(0x19, 9); w8(0x37, 0x20); w8(0x38, 1); }\nvoid loop() { delay(10); }`;
    expect(lv(base)).toBeGreaterThan(3.2); expect(lv(base)).toBeLessThan(3.4); // latched, never cleared: high
    expect(lv(base.replace('w8(0x37, 0x20)', 'w8(0x37, 0xA0)'))).toBeLessThan(0.1); // active low, pending: low
  });
  it('INT stays driven when another pin write forces a pin-level refresh (D3 toggled each pass, then INT read on D2)', () => {
    const code = SKETCH.replace('pinMode(2, INPUT);', 'pinMode(2, INPUT); pinMode(3, OUTPUT);').replace('Serial.print("int=");', 'static int t = 0; t ^= 1; digitalWrite(3, t); Serial.print("int=");');
    const log = run(rig(code, [w('5', ['m', 'INT'], ['uno', 'D2'])]), 900).getSerialLogs().uno ?? '';
    expect(log).toMatch(/int=1 st=1/);
  });
});

