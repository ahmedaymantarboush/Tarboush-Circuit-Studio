// ADXL345 (Analog Devices Rev. G, https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL345.pdf), I2C section:
// ALT ADDRESS high gives 7-bit address 0x1D, grounding the SDO/ALT ADDRESS pin gives 0x53; VIH is 0.7 VDD I/O.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Adxl345 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const PROBE = (a: string) => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${a}); Serial.print("e="); Serial.println(Wire.endTransmission()); } void loop() {}`;
const rig = (addr: string, extra: TcsWire[], props: object = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: PROBE(addr) }] },
  components: [{ id: 'x', kind: 'adxl345', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND']), ...extra],
}) as unknown as TcsProject;
const last = (p: TcsProject) => { const e = new SimulationEngine(p); for (let i = 0; i < 15; i++) e.step(20); return (e.getSerialLogs().uno ?? '').trim().split('\n').pop() ?? ''; };

describe('ADXL345 ALT ADDRESS pin', () => {
  it('ALT grounded answers 0x53 and not 0x1D', () => {
    const lo = w('5', ['gnd', 'GND'], ['x', 'ALT']);
    expect(last(rig('0x53', [lo]))).toBe('e=0');
    expect(last(rig('0x1D', [lo]))).not.toBe('e=0');
  });
  it('ALT unwired answers 0x53 (UNVERIFIED choice: the sheet gives a floating pin no known state)', () => {
    expect(last(rig('0x53', []))).toBe('e=0');
  });
  it('ALT to VDD answers 0x1D and not 0x53', () => {
    const hi = w('5', ['v', 'OUT'], ['x', 'ALT']);
    expect(last(rig('0x1D', [hi]))).toBe('e=0');
    expect(last(rig('0x53', [hi]))).not.toBe('e=0');
  });
  it('props.i2cAddress overrides the pin', () => {
    expect(last(rig('0x53', [w('5', ['v', 'OUT'], ['x', 'ALT'])], { i2cAddress: 0x53 }))).toBe('e=0');
  });
  it('the device takes a fixed or a live address', () => {
    let a = 0x53; const d = new Adxl345(() => a, () => true, () => [0, 0, 1]);
    expect(d.address).toBe(0x53); a = 0x1d; expect(d.address).toBe(0x1d);
    expect(new Adxl345(0x1d, () => true, () => [0, 0, 1]).address).toBe(0x1d);
  });
});
