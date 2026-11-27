// NodeMCU DevKit v1.0 A0: header A0 -> R13 220k -> ADC node, R14 100k from that node to GND (schematic page 7). The ESP8266EX TOUT input range is 0 to 1.0 V (datasheet 4.9).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function read(board: string, pin: string, position: number, vcc = '3V3') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){ delay(1000); }' }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
    wires: [wire('a', ['b', vcc], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 5; i++) e.step(20);
  return Number(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean))[0]);
}
const def: any = (MCU_CATALOG as any[]).find((b) => b.kind === 'esp8266-nodemcu');

describe('NodeMCU A0 divider', () => {
  it('the board declares R13 220k, R14 100k and a 1.0 V full scale', () => {
    expect(def.adcDivider).toEqual({ rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 1 });
  });
  it('3.3 V on A0 clips at 1023 (1.031 V at the ADC node is above the 1.0 V range); the pot floor reads under 12', () => {
    expect(read('esp8266-nodemcu', 'A0', 1)).toBe(1023);
    expect(read('esp8266-nodemcu', 'A0', 0)).toBeLessThan(12);
  });
  it('half of 3.3 V reads 527, not 511 (1.65 V * 100/320 = 0.5156 V of 1.0 V)', () => {
    expect(read('esp8266-nodemcu', 'A0', 0.5)).toBe(527);
  });
  it('a quarter of the pot travel reads 264 (the pot model is not exactly linear at the ends)', () => {
    expect(read('esp8266-nodemcu', 'A0', 0.25)).toBe(264);
  });
  it('the D1 mini keeps its own behaviour (no divider declared, VDD-linear)', () => {
    const d1: any = (MCU_CATALOG as any[]).find((b) => b.kind === 'wemos-d1-mini');
    expect(d1.adcDivider).toBeUndefined();
    const v = read('wemos-d1-mini', 'A0', 0.5);
    expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518);
  });
  it('GPIO15 carries the boot note (schematic page 2: GPIO15 must keep LOW on every boot)', () => {
    const n = String(def.pins.find((p: any) => p.id === 'GPIO15').strappingNote ?? '');
    expect(n).toMatch(/strapping/i); expect(n).toMatch(/LOW/);
  });
});
