// Optional, user-supplied battery internal resistance (`internalResistanceOhm`, default 0). No sheet number is built in:
// the Panasonic NCR18650B and Energizer 522 sheets print none, and the Energizer CR2032 sheet shows IR only as a drawn chart.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { getPropertyFields } from '../catalog/propertySchemas';
import { circuit, run, wire } from './golden/harness';

const KINDS = ['battery-9v', 'battery-cr2032', 'battery-18650'];
/** battery -> R_load -> GND; the + node and the source current. */
const load = (kind: string, props: Record<string, unknown> | undefined, rLoad: number) => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind, props }, { id: 'r', kind: 'resistor', props: { resistance: rLoad } }];
  const ws = [wire('1', ['b', 'B'], ['g', 'GND']), wire('2', ['b', 'A'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
  const t: any = run(circuit(comps as never, ws), 2).tel;
  return { v: t.nodeVoltages['b:A'] as number, i: t.sourceCurrentsMa?.b as number, faults: (t.faults ?? []).map((f: any) => f.id) as string[] };
};

describe('battery internal resistance (user-supplied)', () => {
  it.each(KINDS)('%s: with no value set, or 0, the terminal does not sag (old projects unchanged)', (k) => {
    const v = (COMPONENT_CATALOG.find((c) => c.kind === k)!.defaultProps as any).voltage as number;
    for (const props of [undefined, { internalResistanceOhm: 0 }]) {
      const r = load(k, props, 1);
      expect(r.v).toBeCloseTo(v, 3);
      expect(r.faults).toEqual([]);
    }
  });
  it('a 9 V battery with 10 ohm into 90 ohm sits at 9 x 90 / 100 = 8.1 V and delivers 90 mA (closed form)', () => {
    const r = load('battery-9v', { internalResistanceOhm: 10 }, 90);
    expect(r.v).toBeCloseTo(8.1, 3);
    expect(r.i).toBeCloseTo(90, 1);
    expect(r.faults).toEqual([]);
  });
  it('a CR2032 (3 V) with 15 ohm into 5 ohm sits at 0.75 V', () => {
    expect(load('battery-cr2032', { internalResistanceOhm: 15 }, 5).v).toBeCloseTo(0.75, 3);
  });
  it('the open-circuit voltage is unchanged: no load current, no sag', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'battery-18650', props: { internalResistanceOhm: 50 } }, { id: 'r', kind: 'resistor', props: { resistance: 1e7 } }];
    const ws = [wire('1', ['b', 'B'], ['g', 'GND']), wire('2', ['b', 'A'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
    const t: any = run(circuit(comps as never, ws), 2).tel;
    expect(t.nodeVoltages['b:A']).toBeCloseTo(3.6, 3);
  });
  it('a negative or non-numeric value is treated as 0', () => {
    expect(load('battery-9v', { internalResistanceOhm: -5 }, 90).v).toBeCloseTo(9, 3);
    expect(load('battery-9v', { internalResistanceOhm: 'abc' }, 90).v).toBeCloseTo(9, 3);
  });
  it('a battery with internal resistance wired straight across its own terminals still raises the short-circuit fault', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'battery-9v', props: { internalResistanceOhm: 10 } }];
    const ws = [wire('1', ['b', 'B'], ['g', 'GND']), wire('2', ['b', 'A'], ['g', 'GND'])];
    const t: any = run(circuit(comps as never, ws), 2).tel;
    expect((t.faults ?? []).some((f: any) => String(f.id).startsWith('short-gnd'))).toBe(true);
  });
  it('an infinite value is treated as 0 (no sag, no fault)', () => {
    const r = load('battery-9v', { internalResistanceOhm: Infinity }, 90);
    expect(r.v).toBeCloseTo(9, 3);
    expect(r.faults).toEqual([]);
  });
  it('a non-battery source ignores the prop (a 5 V rail with internalResistanceOhm 10 still gives 5 V into 1 ohm)', () => {
    const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5, internalResistanceOhm: 10 } }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }];
    const ws = [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])];
    expect(((run(circuit(comps as never, ws), 2).tel as any).nodeVoltages['v:OUT'])).toBeCloseTo(5, 3);
  });
  it('a battery with internal resistance into an unterminated resistor raises the same faults as one without (no false floating-subnet warning)', () => {
    const ids = (ir: number) => {
      const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'battery-9v', props: { internalResistanceOhm: ir } }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }, { id: 'r2', kind: 'resistor', props: { resistance: 100 } }];
      const ws = [wire('1', ['b', 'B'], ['g', 'GND']), wire('2', ['b', 'A'], ['r', 'A']), wire('3', ['r', 'B'], ['r2', 'A'])];
      return ((run(circuit(comps as never, ws), 2).tel as any).faults ?? []).map((f: any) => f.id).sort();
    };
    expect(ids(10)).toEqual(ids(0));
  });
  it('terminal short with a 10 ohm internal resistance: the warning stays AND the source still delivers 9 V / 10 ohm = 900 mA; without the resistance the result is unchanged', () => {
    const shorted = (ir: number | undefined) => {
      const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'battery-9v', props: ir === undefined ? undefined : { internalResistanceOhm: ir } }];
      const ws = [wire('1', ['b', 'B'], ['g', 'GND']), wire('2', ['b', 'A'], ['g', 'GND'])];
      const t: any = run(circuit(comps as never, ws), 2).tel;
      return { ids: (t.faults ?? []).map((f: any) => f.id) as string[], i: t.sourceCurrentsMa?.b as number | undefined };
    };
    const withIr = shorted(10);
    expect(withIr.ids.some((x) => x.startsWith('short-gnd'))).toBe(true);
    expect(withIr.i).toBeCloseTo(900, 0);
    const none = shorted(undefined);
    expect(none.ids.some((x) => x.startsWith('short-gnd'))).toBe(true);
    expect(none.i).toBeUndefined(); // the ideal short is dropped from the matrix, as before this change
  });
  it('a very small internal resistance (1 mohm into 1 ohm) is solved exactly: 9 x 1 / 1.001 = 8.991 V; below 1 mohm it is simulated as 1 mohm (declared in the card)', () => {
    expect(load('battery-9v', { internalResistanceOhm: 0.001 }, 1).v).toBeCloseTo(8.991, 3);
    expect(load('battery-9v', { internalResistanceOhm: 0.0001 }, 1).v).toBeCloseTo(8.991, 3);
    expect(load('battery-9v', { internalResistanceOhm: 0.005 }, 1).v).toBeCloseTo(9 / 1.005, 3);
  });
  it.each(KINDS)('%s has a property field "internalResistanceOhm" in ohms, 0 or more, labelled as user-supplied', (k) => {
    const f: any = getPropertyFields(COMPONENT_CATALOG.find((c) => c.kind === k)!).find((x: any) => x.key === 'internalResistanceOhm');
    expect(f).toBeTruthy();
    expect(f.min).toBe(0);
    expect(f.label).toMatch(/user/i);
  });
  it('the bench PSU and the 5 V rail have no such field', () => {
    for (const k of ['bench-psu', 'power-5v']) {
      const d = COMPONENT_CATALOG.find((c) => c.kind === k);
      if (d) expect(getPropertyFields(d).some((x: any) => x.key === 'internalResistanceOhm')).toBe(false);
    }
  });
});
