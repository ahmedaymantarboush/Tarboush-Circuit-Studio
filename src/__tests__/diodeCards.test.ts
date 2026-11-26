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
    expect(vd).toBeCloseTo(1.0, 1); // the card states about 1.0 V
  });
  it('reverse leakage at 5 V is far below the 5 uA datasheet maximum at rated voltage', () => { expect(rev('diode-1n4007', 5)).toBeLessThan(5); });
  it('catalog spec shows the datasheet 1.1 V maximum at 1 A, 1000 V and 1 A', () => {
    const s = part('diode-1n4007').specs as Record<string, string>;
    expect(s.Vf).toBe('1.1V max @1A'); expect(s.Vrrm).toBe('1000V'); expect(s.If).toBe('1A');
  });
});
