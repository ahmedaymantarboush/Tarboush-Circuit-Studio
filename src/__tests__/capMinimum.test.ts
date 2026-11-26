// The solver clamps every capacitor to at least 1 nF (capFarads). The property schema used to allow 0.0001 uF (100 pF), so a
// 100 pF capacitor silently simulated as 1 nF (a 10x error). The schema now stops at 1 nF, and loading an older project that holds a
// smaller value says so. Nothing in the project is edited.
import { describe, expect, it } from 'vitest';
import { normalizeTcsProject } from '../services/exportService';
import { getPropertyFields } from '../catalog/propertySchemas';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const proj = (props: any, kind = 'capacitor-ceramic') => ({
  format: 'tarboush-project', version: 1, name: 'c', boards: [], fileGroups: {}, activeBoardId: '',
  components: [{ id: 'c1', kind, x: 0, y: 0, props }], wires: [],
});
const notes = (p: any) => normalizeTcsProject(p).diagnostics.filter((d) => /capacit/i.test(d));

describe('capacitor minimum', () => {
  it('the property schema minimum for capacitance is 1 nF, the value the solver clamps to', () => {
    const def = COMPONENT_CATALOG.find((c) => c.kind === 'capacitor-ceramic')!;
    const generic: any = getPropertyFields({ ...def, kind: 'custom-cap', interactiveControls: undefined } as any).find((x: any) => x.key === 'capacitanceUf');
    expect(generic.min).toBe(0.001);
    for (const k of ['capacitor-ceramic', 'capacitor-electrolytic']) {
      const d = COMPONENT_CATALOG.find((c) => c.kind === k)!;
      expect((getPropertyFields(d).find((x: any) => x.key === 'capacitanceUf') as any).min).toBeGreaterThanOrEqual(0.001);
    }
  });
  it('the solver really treats 100 pF as 1 nF (the reason for the note): 100 pF and 1 nF give the same first-frame node voltage', () => {
    const at = (uf: number) => {
      const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: uf } }, { id: 'r', kind: 'resistor', props: { resistance: 1e7 } }];
      const ws = [wire('1', ['v', 'OUT'], ['c', 'A']), wire('2', ['c', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
      return (run(circuit(comps as never, ws), 1, 0.02).tel as any).nodeVoltages['r:A'] as number;
    };
    expect(at(0.0001)).toBeCloseTo(at(0.001), 6);
  });
  it('loading a capacitor below 1 nF adds one note naming the part, the stored value and the 1 nF used', () => {
    const n = notes(proj({ capacitanceUf: 0.0001 }));
    expect(n).toHaveLength(1);
    expect(n[0]).toContain('c1');
    expect(n[0]).toMatch(/100 pF|0\.0001/);
    expect(n[0]).toMatch(/1 nF/);
  });
  it('also for the electrolytic kind', () => {
    expect(notes(proj({ capacitanceUf: 0.0005 }, 'capacitor-electrolytic'))).toHaveLength(1);
  });
  it('a stored 0 also gets the note (the solver simulates it as 1 nF); a negative value does not', () => {
    expect(notes(proj({ capacitanceUf: 0 }))).toHaveLength(1);
    expect(notes(proj({ capacitanceUf: -1 }))).toHaveLength(0);
  });
  it('no note at exactly 1 nF, above it, with no props, or with a non-number value', () => {
    expect(notes(proj({ capacitanceUf: 0.001 }))).toHaveLength(0);
    expect(notes(proj({ capacitanceUf: 10 }))).toHaveLength(0);
    expect(notes(proj(undefined))).toHaveLength(0);
    expect(notes(proj({ capacitanceUf: 'abc' }))).toHaveLength(0);
  });
  it('the note does not edit the project', () => {
    const p = proj({ capacitanceUf: 0.0001 });
    const out = normalizeTcsProject(p).project as any;
    expect(out.components[0].props.capacitanceUf).toBe(0.0001);
  });
  it('a non-capacitor part with a capacitanceUf prop gets no note', () => {
    expect(notes(proj({ capacitanceUf: 0.0001 }, 'resistor'))).toHaveLength(0);
  });
});
