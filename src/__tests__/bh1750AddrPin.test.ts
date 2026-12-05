// BH1750FVI (ROHM, https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf), "I2C bus access" slave address:
// ADDR >= 0.7 VCC -> 1011100 (0x5C), ADDR <= 0.3 VCC -> 0100011 (0x23).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { Bh1750 } from '../simulation/devices/i2c';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const SCAN = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } }
  Serial.println("done"); }
void loop() {}`;
function project(extra: TcsWire[], props?: Record<string, unknown>): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: SCAN }] },
    components: [{ id: 'dev', kind: 'bh1750', x: 300, y: 0, props }, { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
    wires: [w('w1', ['uno', 'A4'], ['dev', 'SDA']), w('w2', ['uno', 'A5'], ['dev', 'SCL']), w('w3', ['v5', 'OUT'], ['dev', 'VCC']), w('w4', ['gnd', 'GND'], ['dev', 'GND']), ...extra],
  };
}
const serialOf = (p: TcsProject) => { const e = new SimulationEngine(p); for (let i = 0; i < 15; i++) e.step(20); return e.getSerialLogs().uno ?? ''; };

describe('BH1750 ADDR pin', () => {
  it('answers 0x23 with ADDR unwired or wired to GND', () => {
    expect(serialOf(project([]))).toContain('found 0x23');
    const lo = serialOf(project([w('w5', ['gnd', 'GND'], ['dev', 'ADDR'])]));
    expect(lo).toContain('found 0x23');
    expect(lo).not.toContain('found 0x5C');
  });
  it('answers 0x5C, not 0x23, with ADDR wired to VCC', () => {
    const hi = serialOf(project([w('w5', ['v5', 'OUT'], ['dev', 'ADDR'])]));
    expect(hi).toContain('found 0x5C');
    expect(hi).not.toContain('found 0x23');
  });
  it('props.i2cAddress still overrides the pin', () => {
    expect(serialOf(project([w('w5', ['v5', 'OUT'], ['dev', 'ADDR'])], { i2cAddress: 0x23 }))).toContain('found 0x23');
  });
  it('a fixed or live address source both work on the device', () => {
    let a = 0x23; const d = new Bh1750(() => a, () => 1, () => true);
    expect(d.address).toBe(0x23); a = 0x5c; expect(d.address).toBe(0x5c);
    expect(new Bh1750(0x5c, () => 1, () => true).address).toBe(0x5c);
  });
});
