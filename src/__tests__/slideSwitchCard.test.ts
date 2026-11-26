// SPDT slide switch (SS-12D00 class): `ideal` card. COM is joined to L or to R, never to both (non-shorting), with a perfect contact. The sheets' 30 to 70 milliohm contact resistance is not modelled.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { circuit, run, wire } from './golden/harness';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'slide-switch-spdt')!;
/** 5 V on COM; 1 k loads from L and from R to GND. */
const volts = (closed: boolean) => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind: 'slide-switch-spdt', props: { closed } }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rr', kind: 'resistor', props: { resistance: 1000 } }];
  const ws = [wire('1', ['v', 'OUT'], ['s', 'COM']), wire('2', ['s', 'L'], ['rl', 'A']), wire('3', ['s', 'R'], ['rr', 'A']), wire('4', ['rl', 'B'], ['g', 'GND']), wire('5', ['rr', 'B'], ['g', 'GND'])];
  return (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
};

describe('pins, specs and classification', () => {
  it('three pins L, COM, R in that order; the labels do not claim NC/NO (a slide switch has no normally closed contact)', () => {
    expect(part.pins.map((p) => p.id)).toEqual(['L', 'COM', 'R']);
    expect(part.pins.map((p) => p.label).join(' ')).not.toMatch(/NC|NO/);
  });
  it('the datasheet link is the live SS series sheet (the old ckswitches.com/media/1428 link returned the C&K home page) and the spec has its rating', () => {
    expect(JSON.stringify(part)).toContain('mouser.com/datasheet/2/60/ss-1280350.pdf');
    expect(JSON.stringify(part)).not.toContain('ckswitches.com/media/1428');
    expect(part.specs).toMatchObject({ Throw: 'SPDT 2-Position', Rating: '0.3 A @ 6 VDC' });
  });
  it('classifies as electrical', () => { expect(partCoverage(part as never).level).toBe('electrical'); });
});

describe('contact', () => {
  it('closed false: COM-L carries 5 V to the L load, the R load sees 0 V', () => {
    const v = volts(false);
    expect(v['rl:A']).toBeCloseTo(5, 3);
    expect(v['rr:A']).toBeCloseTo(0, 3);
  });
  it('closed true: COM-R carries 5 V to the R load, the L load sees 0 V', () => {
    const v = volts(true);
    expect(v['rr:A']).toBeCloseTo(5, 3);
    expect(v['rl:A']).toBeCloseTo(0, 3);
  });
  it('never both: in neither position are the two loads at 5 V together (non-shorting)', () => {
    for (const c of [false, true]) { const v = volts(c); expect(v['rl:A'] > 4 && v['rr:A'] > 4).toBe(false); }
  });
});
