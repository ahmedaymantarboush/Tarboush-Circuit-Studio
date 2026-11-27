// micro:bit analog inputs: P0 P1 P2 P3 P4 P10 are the analog pins of the edge connector (micro:bit pins page, opened 2026-11-26; see microbitBoard.test.ts).
// They had no ADC channel in the catalog, so analogRead() read 0 on every pin whatever was wired to it.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const w = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const read = (kind: string, pin: number, pos: number) => {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${pin})); }\nvoid loop(){}` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: pos } }],
    wires: [w('a', ['b', '3V'], ['pot', 'VCC']), w('c', ['b', 'GND'], ['pot', 'GND']), w('d', ['b', `P${pin}`], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 40; i++) e.step(20);
  return Number(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '') as string).split(/\r?\n/).filter(Boolean)[0]);
};

describe.each(['microbit-v2', 'microbit-v1'])('%s analogRead', (kind) => {
  it('the six analog pins carry their pin number as the ADC channel; the others have none', () => {
    const pins = getBoardDefinition(kind).pins as any[];
    for (const n of [0, 1, 2, 3, 4, 10]) expect(pins.find((p) => p.id === `P${n}`).adcChannel).toBe(n);
    for (const n of [5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 19, 20]) expect(pins.find((p) => p.id === `P${n}`).adcChannel).toBeUndefined();
  });
  it.each([0, 1, 2, 3, 4, 10])('P%i reads a pot: near zero at 0, mid-scale at half, near full at the top', (n) => {
    const lo = read(kind, n, 0), mid = read(kind, n, 0.5), hi = read(kind, n, 1);
    expect(lo).toBeLessThan(100); // the potentiometer model leaves about 1 percent at position 0
    expect(hi).toBeGreaterThan(mid * 1.8);
    expect(mid).toBeGreaterThan(100);
  });
});
