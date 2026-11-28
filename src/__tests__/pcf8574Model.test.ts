// PCF8574 (TI SCPS068K, Sept 2024, https://www.ti.com/lit/ds/symlink/pcf8574.pdf): no registers, write byte = port, read byte = pin levels, extra written bytes ignored,
// VIH 0.7 x VCC, VCC 2.5 to 6 V, address 0100 A2 A1 A0. Notes in docs/validation/pcf8574.md.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { I2cBus, Pcf8574 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const mk = (pins: (i: number) => number = () => 5, on = () => true) => new Pcf8574(0x20, on, pins, () => 5);

describe('Pcf8574 device', () => {
  it('after power-on every pin is released and the port reads the pins: 0xFF with all pins at VCC', () => {
    expect(mk().read(1)).toEqual([0xff]);
  });
  it('a written 0 reads 0 even if the pin is held high; a written 1 reads the pin', () => {
    const d = mk(); d.write([0x0f]);
    expect(d.read(1)).toEqual([0x0f]);
    const e = mk((i) => (i === 0 ? 0 : 5)); e.write([0xff]);
    expect(e.read(1)).toEqual([0xfe]);
  });
  it('only the first data byte is used, a probe with no data keeps the latch', () => {
    const d = mk(); d.write([0xaa, 0x55]);
    expect(d.portLatch()).toBe(0xaa);
    d.write([]);
    expect(d.portLatch()).toBe(0xaa);
  });
  it('a pin reads high from 0.7 x VCC (3.5 V at 5 V) and low below it', () => {
    const lo = mk(() => 3.49); expect(lo.read(1)).toEqual([0]);
    const hi = mk(() => 3.5); expect(hi.read(1)).toEqual([0xff]);
  });
  it('every byte of a multi-byte read is a fresh sample of the port', () => {
    let v = 5; const d = mk(() => v);
    expect(d.read(1)).toEqual([0xff]);
    v = 0; expect(d.read(2)).toEqual([0, 0]);
  });
  it('a power cycle returns the latch to all ones', () => {
    let on = true; const d = mk(() => 5, () => on);
    d.write([0x00]); expect(d.portLatch()).toBe(0);
    d.powered(); on = false; d.powered(); on = true; d.powered();
    expect(d.portLatch()).toBe(0xff);
  });
  it('a supply loss on an idle bus (no transaction, one tick) returns the latch to all ones', () => {
    let on = true; const d = mk(() => 5, () => on);
    d.powered(); d.write([0x00]); expect(d.portLatch()).toBe(0x00);
    on = false; d.tick(); on = true; d.tick();
    expect(d.portLatch()).toBe(0xff);
  });
  it('an unpowered part does not answer an address probe', () => {
    expect(new I2cBus([mk(() => 5, () => false)]).probe(0x20)).toBe(false);
    expect(new I2cBus([mk()]).probe(0x20)).toBe(true);
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rig = (code: string, vcc: number, extra: TcsWire[] = [], more: object[] = []): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [{ id: 'x', kind: 'pcf8574', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: vcc } }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }, ...more],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND']), ...extra],
}) as unknown as TcsProject;
const run = (p: TcsProject, ms = 400) => { const e = new SimulationEngine(p); for (let i = 0; i < ms / 20; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };

const SK = (val: string) => `#include <Wire.h>
void setup() { Serial.begin(9600); pinMode(2, INPUT); Wire.begin(); Wire.beginTransmission(0x20); Wire.write(${val}); Serial.print("end="); Serial.println(Wire.endTransmission()); }
void loop() { Wire.requestFrom(0x20, 1); int b = Wire.read(); Serial.print("rd="); Serial.print(b, HEX); Serial.print(" d2="); Serial.println(digitalRead(2)); delay(100); }`;

describe('Pcf8574 through the real engine', () => {
  it('a sketch writes 0xFE: P0 pulls the wired Uno pin D2 low, P1 held to ground by 1 kohm reads 0, unwired P2 reads 1 (pull-up): reads 0xFC', () => {
    const p = rig(SK('0xFE'), 5, [w('5', ['x', 'P0'], ['uno', 'D2']), w('6', ['x', 'P1'], ['r', 'A']), w('7', ['r', 'B'], ['gnd', 'GND'])], [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } }]);
    const log = run(p);
    expect(log).toContain('end=0');
    expect(log).toMatch(/rd=FC d2=0/);
  });
  it('writing 0xFF releases P0: the pull-up lifts D2 to 1 and the port reads 0xFF', () => {
    const log = run(rig(SK('0xFF'), 5, [w('5', ['x', 'P0'], ['uno', 'D2'])]));
    expect(log).toMatch(/rd=FF d2=1/);
  });
  it('below the 2.5 V minimum supply the part does not answer (end=2: address NACK)', () => {
    expect(run(rig(SK('0xFF'), 2.4))).toContain('end=2');
    expect(run(rig(SK('0xFF'), 2.5))).toContain('end=0');
  });
  it('the weak pull-up is strong enough to read high through 200 kohm to ground (4 V) and not through 20 kohm', () => {
    const sk = SK('0xFF').replace('Serial.print(b, HEX)', 'Serial.print(b & 0x18, HEX)');
    const p = rig(sk, 5, [w('5', ['x', 'P3'], ['r', 'A']), w('6', ['r', 'B'], ['gnd', 'GND']), w('7', ['x', 'P4'], ['s', 'A']), w('8', ['s', 'B'], ['gnd', 'GND'])],
      [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 200000 } }, { id: 's', kind: 'resistor', x: 0, y: 0, props: { resistance: 20000 } }]);
    expect(run(p)).toMatch(/rd=8 /);
  });
  it('when the supply drops after a write of 0 the part releases its pins (an unpowered part sinks nothing): D2, pulled up by 10 kohm from another 3.3 V rail, goes high', () => {
    const quiet = SK('0xFE').replace(/void loop\(\) \{.*\}$/s, 'void loop() { Serial.print("d2="); Serial.println(digitalRead(2)); delay(100); }');
    const p = rig(quiet, 5, [w('5', ['x', 'P0'], ['uno', 'D2']), w('6', ['uno', 'D2'], ['rp', 'A']), w('7', ['rp', 'B'], ['v3', 'OUT'])],
      [{ id: 'rp', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }, { id: 'v3', kind: 'power-3v3', x: 0, y: 0 }]);
    const e = new SimulationEngine(p);
    for (let i = 0; i < 15; i++) e.step(20);
    expect(e.getSerialLogs().uno).toMatch(/d2=0/);
    ((p.components as any[]).find((c) => c.id === 'v').props as any).voltage = 0; e.updateProjectTopology(p);
    for (let i = 0; i < 20; i++) e.step(20);
    const last = (e.getSerialLogs().uno ?? '').trim().split(/\r?\n/).pop() ?? '';
    expect(last).toContain('d2=1');
  });
  it('with SDA unwired it does not answer', () => {
    const p = rig(SK('0xFF'), 5); p.wires = p.wires.filter((x) => x.id !== '1');
    expect(run(p)).toContain('end=2');
  });
});
