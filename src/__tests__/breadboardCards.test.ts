// Half (BB-400) and mini (BB-170) breadboards: `ideal` cards. Each pin is one connected strip (a rail, or a 5-hole strip); a strip is a perfect conductor, the contact resistance and 2 to 25 pF per contact of the sheets are not modelled. The four rails of the half board are four separate strips (Jameco BB400 sheet).
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { circuit, near, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
/** 5 V -> board pin `a` ... board pin `b` -> 1 kohm -> GND, board `kind`; returns the node voltages (r:A is the 1 k top). */
const via = (kind: string, a: string, b: string) => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }];
  const ws = [wire('1', ['v', 'OUT'], ['b', a]), wire('2', ['b', b], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
  return (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
};

describe('pins, specs and classification', () => {
  it('half board: 4 rail pins (top and bottom, + and -) and all 60 strips as pins; Jameco BB400 sheet, 0.1 in pitch, 36 V 2 A', () => {
    const p = part('breadboard-half');
    expect(p.pins).toHaveLength(64); // 4 rails + 60 strips (see breadboardStrips.test.ts for every id)
    expect(p.pins.slice(0, 2).map((x) => x.id)).toEqual(['TOP_PLUS', 'TOP_MINUS']);
    expect(p.pins.slice(-2).map((x) => x.id)).toEqual(['BOT_PLUS', 'BOT_MINUS']);
    expect(p.specs).toMatchObject({ Points: '400', Pitch: '2.54 mm', Rating: '36 V, 2 A' });
    expect(JSON.stringify(p)).toContain('jameco.com/Jameco/Products/ProdDS/2123830.pdf');
  });
  it('the half board description does not claim that the top and bottom rails are joined (the sheet has four separate rails)', () => {
    expect(part('breadboard-half').description ?? (part('breadboard-half') as any).desc).not.toMatch(/joined/i);
  });
  it('mini board: all 34 strips as pins (17 columns x 2), no rails; Jameco BB170 sheet, 36 V 2 A (every id is in breadboardMini.test.ts)', () => {
    const p = part('breadboard-mini');
    expect(p.pins).toHaveLength(34);
    expect(p.pins[0].id).toBe('C01_AE');
    expect(p.pins[33].id).toBe('C17_FJ');
    expect(p.specs).toMatchObject({ Points: '170', Pitch: '2.54 mm', Rating: '36 V, 2 A' });
    expect(JSON.stringify(p)).toContain('jameco.com/Jameco/Products/ProdDS/2890287.pdf');
  });
  it('both classify as electrical (their strips are nets in the solver)', () => {
    for (const k of ['breadboard-half', 'breadboard-mini']) expect(partCoverage(part(k) as never).level, k).toBe('electrical');
  });
});

describe('breadboard-half strips', () => {
  it('a strip is one net: the same pin reached by two wires carries the source through (5 V at the load)', () => {
    expect(near(via('breadboard-half', 'TOP_PLUS', 'TOP_PLUS')['r:A'], 5, 0.001)).toBe(true);
    expect(near(via('breadboard-half', 'ROW_10', 'ROW_10')['r:A'], 5, 0.001)).toBe(true);
  });
  it('the top + rail is NOT joined to the bottom + rail, and the top - rail is NOT joined to the bottom - rail', () => {
    expect(via('breadboard-half', 'TOP_PLUS', 'BOT_PLUS')['r:A']).toBeLessThan(0.1);
    expect(via('breadboard-half', 'TOP_MINUS', 'BOT_MINUS')['r:A']).toBeLessThan(0.1);
  });
  it('a + rail is not joined to its - rail, or to a column; two columns are separate strips', () => {
    expect(via('breadboard-half', 'TOP_PLUS', 'TOP_MINUS')['r:A']).toBeLessThan(0.1);
    expect(via('breadboard-half', 'BOT_PLUS', 'BOT_MINUS')['r:A']).toBeLessThan(0.1);
    expect(via('breadboard-half', 'TOP_PLUS', 'ROW_1')['r:A']).toBeLessThan(0.1);
    expect(via('breadboard-half', 'ROW_1', 'ROW_5')['r:A']).toBeLessThan(0.1);
  });
  it('a wire from the bottom rail to the top rail (a jumper, as on a real board) joins them', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-half' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }];
    const ws = [wire('1', ['v', 'OUT'], ['b', 'TOP_PLUS']), wire('j', ['b', 'TOP_PLUS'], ['b', 'BOT_PLUS']), wire('2', ['b', 'BOT_PLUS'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
    expect(near(((run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>)['r:A'], 5, 0.001)).toBe(true);
  });
});

describe('breadboard-mini strips', () => {
  it('a strip is one net (5 V through), two strips are separate, and the two strips of one column are separate too', () => {
    expect(near(via('breadboard-mini', 'C05_AE', 'C05_AE')['r:A'], 5, 0.001)).toBe(true);
    expect(via('breadboard-mini', 'C01_AE', 'C05_AE')['r:A']).toBeLessThan(0.1);
    expect(via('breadboard-mini', 'C05_AE', 'C05_FJ')['r:A']).toBeLessThan(0.1);
  });
  it('an old column id still works: COL_5 is the upper strip of column 5 (every old id is in breadboardMini.test.ts)', () => {
    expect(near(via('breadboard-mini', 'COL_5', 'COL_5')['r:A'], 5, 0.001)).toBe(true);
    expect(near(via('breadboard-mini', 'COL_5', 'C05_AE')['r:A'], 5, 0.001)).toBe(true);
    expect(via('breadboard-mini', 'COL_1', 'COL_5')['r:A']).toBeLessThan(0.1);
  });
});
