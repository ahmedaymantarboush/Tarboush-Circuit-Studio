// Pushbutton (Omron B3F), SPST toggle (C&K 7000 series) and 4-way DIP switch (CTS 206): `ideal` cards. A closed contact is a short (the sheets' 10 to 100 milliohm contact resistances are not modelled), an open contact is an open circuit.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { circuit, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
/** 5 V -> switch pin `a` ... switch pin `b` -> 1 kohm -> GND; returns the node voltages. */
const through = (kind: string, props: Record<string, unknown>, a = 'A', b = 'B') => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind, props }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }];
  const ws = [wire('1', ['v', 'OUT'], ['s', a]), wire('2', ['s', b], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
  const t: any = run(circuit(comps, ws), 3).tel;
  return t.nodeVoltages as Record<string, number>;
};

describe('pins, specs and classification', () => {
  it('pushbutton: pins A and B (labels 1 and 2), Omron B3F link and sheet values (5 ms max bounce, 1 to 50 mA at 3 to 24 VDC)', () => {
    expect(part('pushbutton').pins.map((p) => [p.id, p.label])).toEqual([['A', '1'], ['B', '2']]);
    expect(part('pushbutton').specs).toMatchObject({ Contact: 'SPST-NO', Bounce: '5 ms max', Rating: '1–50 mA, 3–24 VDC' });
    expect(part('pushbutton').datasheetUrl ?? (part('pushbutton') as any).datasheet).toContain('en-b3f.pdf');
  });
  it('toggle-switch: SPST pins A and B, the C&K 7000 series sheet (Littelfuse copy) and its Q-contact rating', () => {
    expect(part('toggle-switch').pins.map((p) => p.id)).toEqual(['A', 'B']);
    expect(part('toggle-switch').specs).toMatchObject({ Rating: '5 A @ 120 V AC / 28 V DC (Q contacts)' });
    expect(JSON.stringify(part('toggle-switch'))).toContain('littelfuse-ck-toggle-7000-series-datasheet');
  });
  it('dip-switch-4: A1..A4 left, B1..B4 right, CTS 206 sheet link; the pin numbering of the sheet is not read, so it is unverified', () => {
    expect(part('dip-switch-4').pins.filter((p) => p.side === 'left').map((p) => p.id)).toEqual(['A1', 'A2', 'A3', 'A4']);
    expect(part('dip-switch-4').pins.filter((p) => p.side === 'right').map((p) => p.id)).toEqual(['B1', 'B2', 'B3', 'B4']);
    expect(JSON.stringify(part('dip-switch-4'))).toContain('CTS-Switches-DIP-206-Series-Datasheet.pdf');
  });
  it('all three classify as electrical (solved with the circuit)', () => {
    for (const k of ['pushbutton', 'toggle-switch', 'dip-switch-4']) expect(partCoverage(part(k) as never).level, k).toBe('electrical');
  });
});

describe('pushbutton contact', () => {
  it('open: the 1 k load sees 0 V; pressed: 5 V; latched (held) 5 V; both off: 0 V again', () => {
    expect(Math.abs(through('pushbutton', { pressed: false, latched: false })['r:A'])).toBeLessThan(1e-3);
    expect(through('pushbutton', { pressed: true })['r:A']).toBeCloseTo(5, 3);
    expect(through('pushbutton', { latched: true })['r:A']).toBeCloseTo(5, 3);
  });
});

describe('SPST toggle contact', () => {
  it('open: 0 V; closed: 5 V', () => {
    expect(Math.abs(through('toggle-switch', { closed: false })['r:A'])).toBeLessThan(1e-3);
    expect(through('toggle-switch', { closed: true })['r:A']).toBeCloseTo(5, 3);
  });
});

describe('4-way DIP switch: four independent SPST contacts (pair Ai to Bi)', () => {
  it('each position closes only its own pair', () => {
    for (let i = 1; i <= 4; i++) {
      const props = Object.fromEntries([1, 2, 3, 4].map((k) => [`sw${k}`, k === i]));
      expect(through('dip-switch-4', props, `A${i}`, `B${i}`)['r:A'], `sw${i} closed`).toBeCloseTo(5, 3);
      for (let j = 1; j <= 4; j++) if (j !== i) expect(Math.abs(through('dip-switch-4', props, `A${j}`, `B${j}`)['r:A']), `sw${i} closed, pair ${j}`).toBeLessThan(1e-3);
    }
  });
  it('a closed position does not connect to another pair: sw1 closed, 5 V on A2 reaches nothing on B1', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind: 'dip-switch-4', props: { sw1: true } }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }];
    const ws = [wire('1', ['v', 'OUT'], ['s', 'A2']), wire('2', ['s', 'B1'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
    expect(Math.abs((run(circuit(comps, ws), 3).tel as any).nodeVoltages['r:A'])).toBeLessThan(1e-3);
  });
});
