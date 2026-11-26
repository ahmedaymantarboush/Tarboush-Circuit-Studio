// bridge-rectifier is the Diodes Inc MB10S (DS39045 Rev 3-2): VRRM 1000 V, IO 0.8 A (0.5 A on the small pad), VF typ 0.93 V and max 1.1 V per element at
// 0.8 A, IFSM 30 A, IR 5 uA max at 1000 V. Pins: 1 +, 2 ~, 3 -, 4 ~. Internal schematic: each ~ pin goes to + through a diode, and - goes to each ~ pin.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'bridge-rectifier')!;
const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });
const B = { id: 'b', kind: 'bridge-rectifier' };
const nv = (comps: object[], wires: ReturnType<typeof wire>[]) => (run(circuit(comps as never, wires), 5).tel as any).nodeVoltages as Record<string, number>;

describe('bridge-rectifier against the MB10S sheet', () => {
  it('per-element forward voltage at about 0.8 A is under the 1.1 V maximum (and not under the 0.93 V typical: the model is the conservative side)', () => {
    // 5 V into AC1, load from + to - (- tied to ground): one element (AC1 to +) is in series with the load.
    const v = nv([V5, GND, R('r', 4.9), B], [wire('1', ['v', 'OUT'], ['b', 'AC1']), wire('2', ['b', 'AC2'], ['g', 'GND']), wire('3', ['b', 'PLUS'], ['r', 'A']), wire('4', ['r', 'B'], ['b', 'MINUS']), wire('5', ['b', 'MINUS'], ['g', 'GND'])]);
    const i = v['r:A'] / 4.9;
    expect(i).toBeGreaterThan(0.7); expect(i).toBeLessThan(0.9);
    const perElement = 5 - v['r:A']; // the drop across the one conducting element
    expect(perElement).toBeLessThan(1.1);
    expect(perElement).toBeGreaterThan(0.93);
  });
  it('full wave: the + pin is positive whichever AC pin carries the 5 V', () => {
    const w = (a: string, b: string) => [wire('1', ['v', 'OUT'], ['b', a]), wire('2', ['b', b], ['g', 'GND']), wire('3', ['b', 'PLUS'], ['r', 'A']), wire('4', ['r', 'B'], ['b', 'MINUS']), wire('5', ['b', 'MINUS'], ['g', 'GND'])];
    expect(nv([V5, GND, R('r', 1000), B], w('AC1', 'AC2'))['r:A']).toBeGreaterThan(3);
    expect(nv([V5, GND, R('r', 1000), B], w('AC2', 'AC1'))['r:A']).toBeGreaterThan(3);
  });
  it('reverse blocking: 5 V on + leaks far less than the 5 uA maximum into a 1 kohm load on each AC pin', () => {
    const v = nv([V5, GND, R('r1', 1000), R('r2', 1000), B], [wire('1', ['v', 'OUT'], ['b', 'PLUS']), wire('2', ['b', 'AC1'], ['r1', 'A']), wire('3', ['r1', 'B'], ['g', 'GND']),
      wire('4', ['b', 'AC2'], ['r2', 'A']), wire('5', ['r2', 'B'], ['g', 'GND']), wire('6', ['b', 'MINUS'], ['g', 'GND'])]);
    expect(Math.abs(v['r1:A'])).toBeLessThan(0.005); expect(Math.abs(v['r2:A'])).toBeLessThan(0.005);
  });
  it('catalog spec and datasheet link are the MB10S ones (1000 V, 0.8 A, VF 1.1 V max at 0.8 A), not the MB2S/4S/6S sheet', () => {
    const s = part.specs as Record<string, string>;
    expect(s.Vrrm).toBe('1000V'); expect(s.Io).toBe('0.8A'); expect(s.Vf).toBe('1.1V max @0.8A per diode');
    expect(JSON.stringify(part)).toContain('diodes.com/assets/Datasheets/MB10S.pdf');
    expect(JSON.stringify(part)).not.toContain('88661');
  });
  it('pins are AC1, AC2, PLUS and MINUS', () => { expect(part.pins.map((p) => p.id).sort()).toEqual(['AC1', 'AC2', 'MINUS', 'PLUS']); });
});
