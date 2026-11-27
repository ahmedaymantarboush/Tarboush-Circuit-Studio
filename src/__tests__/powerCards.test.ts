// Batteries and fixed rails are ideal voltage sources: the voltage is the `voltage` prop, with no internal resistance, no sag under load and no capacity depletion.
// Sheets: Energizer 522 (9 V alkaline, form 522GL1019), Energizer CR2032 (form 2032NA0618), Panasonic NCR18650B (v13.11 R1).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const GND = { id: 'g', kind: 'power-gnd' };
const load = (kind: string, ohms: number, props: Record<string, unknown> = {}) => {
  const t: any = run(circuit([{ id: 'b', kind, props }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }], [wire('1', ['b', 'A'], ['r', 'A']), wire('2', ['r', 'B'], ['b', 'B'])]), 3).tel;
  return t as { nodeVoltages: Record<string, number>; totalCurrentMa: number };
};
const rail = (kind: string, ohms: number) => {
  const t: any = run(circuit([{ id: 'p', kind }, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }], [wire('1', ['p', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]), 3).tel;
  return t.nodeVoltages['r:A'] as number;
};

describe('catalog values follow the sheets', () => {
  it('battery-9v: Energizer 522, 9.0 V nominal, capacity chart reading about 550 mAh', () => {
    const p = part('battery-9v');
    expect(p.defaultProps).toMatchObject({ voltage: 9.0, capacityMah: 550 });
    expect(p.datasheetUrl).toBe('https://data.energizer.com/pdfs/522.pdf');
  });
  it('battery-cr2032: 3.0 V nominal, 235 mAh typical to 2.0 V (not 225), the live Energizer sheet link', () => {
    const p = part('battery-cr2032');
    expect(p.defaultProps).toMatchObject({ voltage: 3.0, capacityMah: 235 });
    expect(p.datasheetUrl).toBe('https://energizer.com/wp-content/uploads/2025/01/cr2032.pdf');
  });
  it('battery-18650: Panasonic NCR18650B, 3.6 V nominal and 3350 mAh typical (the sheet it links), not 3.7 V and 2600 mAh', () => {
    const p = part('battery-18650');
    expect(p.defaultProps).toMatchObject({ voltage: 3.6, capacityMah: 3350 });
    expect(p.partNumber).toBe('NCR18650B');
    expect(p.datasheetUrl).toBe('https://www.batteryspace.com/prod-specs/NCR18650B.pdf');
  });
});

describe('ideal source behaviour', () => {
  for (const [kind, volts] of [['battery-9v', 9], ['battery-cr2032', 3], ['battery-18650', 3.6]] as const) {
    it(`${kind}: the + pin sits at ${volts} V with the - pin as the reference, at 1 kohm and at 1 ohm (no internal resistance, no sag)`, () => {
      expect(load(kind, 1000).nodeVoltages['r:A']).toBeCloseTo(volts, 3);
      expect(load(kind, 1).nodeVoltages['r:A']).toBeCloseTo(volts, 3);
    });
  }
  it('the voltage prop sets the source: a 9 V battery set to 7.2 V gives 7.2 V', () => { expect(load('battery-9v', 1000, { voltage: 7.2 }).nodeVoltages['r:A']).toBeCloseTo(7.2, 3); });
  it('capacityMah does not change the electrical result (no depletion): 3 frames or 100 frames read the same', () => {
    const p = circuit([{ id: 'b', kind: 'battery-cr2032', props: { capacityMah: 1 } }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [wire('1', ['b', 'A'], ['r', 'A']), wire('2', ['r', 'B'], ['b', 'B'])]);
    const t: any = run(p, 100, 1).tel;
    expect(t.nodeVoltages['r:A']).toBeCloseTo(3, 3);
  });
  it('power-5v and power-3v3 hold 5.0 V and 3.3 V at 1 kohm and 1 ohm (no current limit)', () => {
    for (const ohms of [1000, 1]) { expect(rail('power-5v', ohms)).toBeCloseTo(5.0, 3); expect(rail('power-3v3', ohms)).toBeCloseTo(3.3, 3); }
  });
});

describe('no invented ratings', () => {
  it('rails and the bench supply show no MaxCurrent or numeric current limit, since none is modelled or sourced', () => {
    for (const k of ['power-5v', 'power-3v3', 'bench-psu']) {
      const sp: any = part(k).specs;
      expect(sp.MaxCurrent).toBeUndefined();
      expect(sp.CurrentLimit).toMatch(/not enforced/);
    }
  });
  it('bench-psu: ideal adjustable source, + pin at the voltage prop at 1 kohm and 1 ohm', () => {
    for (const v of [1.2, 5, 24]) { expect(load('bench-psu', 1000, { voltage: v }).nodeVoltages['r:A']).toBeCloseTo(v, 3); expect(load('bench-psu', 1, { voltage: v }).nodeVoltages['r:A']).toBeCloseTo(v, 3); }
  });
});


describe('bottom dock battery-life numbers match the catalog capacities', () => {
  it('the CR2032 and 18650 lines use the catalog capacityMah (235 and 3350), the 9 V line uses 550', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/components/BottomDock.tsx', 'utf8');
    const { makeEB } = await import('../services/editorBarStrings');
    for (const [kind, key] of [['battery-cr2032', 'bdCoin'], ['battery-18650', 'bdLi'], ['battery-9v', 'bd9v']] as const) {
      const mah = (part(kind).defaultProps as any).capacityMah as number;
      const line = src.split('\n').find((l) => l.includes(`t('${key}')`) && l.includes('formatHours'));
      expect(line, key).toBeDefined();
      expect(line).toContain(`formatHours(${mah})`);
      for (const lang of ['EN', 'AR'] as const) expect(makeEB(lang)(key as any)).toContain(`(${mah} mAh)`);
    }
  });
});
