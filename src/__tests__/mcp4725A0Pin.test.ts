// MCP4725 (Microchip DS22039D, https://ww1.microchip.com/downloads/en/devicedoc/22039d.pdf), section 7.2 Device Addressing:
// device code 1100, A2 and A1 factory set, A0 the logic level of the A0 pin. A0 input levels (electrical characteristics): high >= 0.8 VDD, low <= 0.2 VDD.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Mcp4725 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const SK = (addr: string) => `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin(); Wire.beginTransmission(${addr}); Wire.write(8); Wire.write(0); Serial.print("e="); Serial.println(Wire.endTransmission()); }
void loop() {}`;
const rig = (addr: string, extra: TcsWire[], props: object = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: SK(addr) }] },
  components: [{ id: 'x', kind: 'mcp4725', x: 300, y: 0, props }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
  wires: [w('1', ['uno', 'A4'], ['x', 'SDA']), w('2', ['uno', 'A5'], ['x', 'SCL']), w('3', ['v', 'OUT'], ['x', 'VCC']), w('4', ['gnd', 'GND'], ['x', 'GND']), ...extra],
}) as unknown as TcsProject;
const log = (p: TcsProject) => { const e = new SimulationEngine(p); for (let i = 0; i < 15; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };
const A0_HI = w('5', ['v', 'OUT'], ['x', 'A0']);
const A0_LO = w('5', ['gnd', 'GND'], ['x', 'A0']);

describe('MCP4725 A0 pin', () => {
  it('A0 unwired or to GND answers 0x60 and not 0x61', () => {
    expect(log(rig('0x60', []))).toContain('e=0');
    expect(log(rig('0x60', [A0_LO]))).toContain('e=0');
    expect(log(rig('0x61', [A0_LO]))).toContain('e=2');
  });
  it('A0 to VDD answers 0x61 and not 0x60', () => {
    expect(log(rig('0x61', [A0_HI]))).toContain('e=0');
    expect(log(rig('0x60', [A0_HI]))).toContain('e=2');
  });
  it('props.i2cAddress overrides the pin', () => {
    expect(log(rig('0x60', [A0_HI], { i2cAddress: 0x60 }))).toContain('e=0');
  });
  it('the device takes a fixed or a live address', () => {
    let a = 0x60; const d = new Mcp4725(() => a, () => true);
    expect(d.address).toBe(0x60); a = 0x61; expect(d.address).toBe(0x61);
    expect(new Mcp4725(0x61, () => true).address).toBe(0x61);
  });
});
