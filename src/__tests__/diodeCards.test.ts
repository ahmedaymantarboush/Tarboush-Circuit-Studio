// 1N4148 (Vishay 81857 Rev 1.6) and 1N4007 (Vishay 88503, 1N4001..1N4007 sheet). The solver models each as a Shockley junction pinned through the
// catalog point (0.7 V and 0.75 V at 5 mA, n = 1.8). These tests hold that model to the datasheet numbers that were read, not to a typical curve.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = (kind: string) => COMPONENT_CATALOG.find((c) => c.kind === kind)!;
const fwd = (kind: string, ohms: number, vs = 5) => {
  const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: vs } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'd', kind }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])]), 5).tel as any;
  return { vd: t.nodeVoltages['d:A'] as number, iMa: ((vs - t.nodeVoltages['d:A']) / ohms) * 1000 };
};
const rev = (kind: string, vs: number) => {
  const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: vs } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'd', kind }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'K']), wire('3', ['d', 'A'], ['g', 'GND'])]), 5).tel as any;
  return (vs - t.nodeVoltages['d:K']) / 1000 * 1e6; // microamps
};

describe('1N4148 against Vishay 81857', () => {
  it('forward voltage at 10 mA is below the datasheet maximum of 1 V', () => {
    const { vd, iMa } = fwd('diode-1n4148', 430);
    expect(iMa).toBeGreaterThan(9); expect(iMa).toBeLessThan(11);
    expect(vd).toBeLessThan(1);
    expect(vd).toBeCloseTo(0.73, 1); // the card states about 0.73 V
  });
  it('reverse leakage at 5 V is far below the 5 uA datasheet maximum at 75 V', () => { expect(rev('diode-1n4148', 5)).toBeLessThan(5); });
  it('catalog spec shows the datasheet forward-voltage maximum and continuous current, not the old 0.72 V / 200 mA', () => {
    const s = part('diode-1n4148').specs as Record<string, string>;
    expect(s.Vf).toBe('1V max @10mA'); expect(s.If).toBe('300mA'); expect(s.Vrrm).toBe('100V');
  });
});

describe('1N4007 against Vishay 88503', () => {
  it('forward voltage at about 1 A is below the datasheet maximum of 1.1 V', () => {
    const { vd, iMa } = fwd('diode-1n4007', 4);
    expect(iMa).toBeGreaterThan(900); expect(iMa).toBeLessThan(1100);
    expect(vd).toBeLessThan(1.1);
    expect(vd).toBeCloseTo(0.996, 2); // the card states about 1.0 V; 0.996 is the n = 1.8 fit through 0.75 V at 5 mA (n = 1.5 gives 0.956)
  });
  it('reverse leakage at 5 V is far below the 5 uA datasheet maximum at rated voltage', () => { expect(rev('diode-1n4007', 5)).toBeLessThan(5); });
  it('catalog spec shows the datasheet 1.1 V maximum at 1 A, 1000 V and 1 A', () => {
    const s = part('diode-1n4007').specs as Record<string, string>;
    expect(s.Vf).toBe('1.1V max @1A'); expect(s.Vrrm).toBe('1000V'); expect(s.If).toBe('1A');
  });
});

describe('the n = 1.8 fit is pinned at a second current on each diode', () => {
  // V(I) = Vref + n VT ln(I / 5 mA) with n = 1.8, VT = 25.85 mV: 0.7 V (1N4148) and 0.75 V (1N4007) at 5 mA. n = 1.5 moves these by 0.02 to 0.04 V.
  it('1N4148 at about 1 mA is 0.625 V and at about 100 mA is 0.839 V', () => {
    const lo = fwd('diode-1n4148', 4375); const hi = fwd('diode-1n4148', 41.6);
    expect(lo.iMa).toBeGreaterThan(0.95); expect(lo.iMa).toBeLessThan(1.05); expect(lo.vd).toBeCloseTo(0.625, 2);
    expect(hi.iMa).toBeGreaterThan(95); expect(hi.iMa).toBeLessThan(105); expect(hi.vd).toBeCloseTo(0.839, 2);
  });
  it('1N4007 at about 1 mA is 0.675 V and at about 100 mA is 0.889 V', () => {
    const lo = fwd('diode-1n4007', 4325); const hi = fwd('diode-1n4007', 41.1);
    expect(lo.iMa).toBeGreaterThan(0.95); expect(lo.iMa).toBeLessThan(1.05); expect(lo.vd).toBeCloseTo(0.675, 2);
    expect(hi.iMa).toBeGreaterThan(95); expect(hi.iMa).toBeLessThan(105); expect(hi.vd).toBeCloseTo(0.889, 2);
  });
});
