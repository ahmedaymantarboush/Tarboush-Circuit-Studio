// ldr (GL5528 CdS cell): R at 10 lux 8 to 20 kohm, dark R 1.0 Mohm min, gamma 0.7 between 10 and 100 lux, 100 mW, 150 V max, -30 to +70 C (SparkFun SEN-09088 sheet).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { ldrResistance, resolveParam } from '../simulation/models/registry';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'ldr')!;
/** 5 V into the LDR, 10 k to GND: the divider midpoint gives the LDR resistance. */
const rOf = (lux: number) => {
  const v = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'l', kind: 'ldr', props: { lux } }, { id: 'r', kind: 'resistor', props: { resistance: 10000 } }], [
    wire('1', ['v', 'OUT'], ['l', '1']), wire('2', ['l', '2'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])])).tel.nodeVoltages['r:A'];
  return (10000 * (5 - v)) / v;
};
describe('ldr GL5528 resistance', () => {
  it('at 10 lux the solved circuit reads inside the sheet band 8 to 20 kohm', () => {
    const r = rOf(10);
    expect(r).toBeGreaterThan(8000);
    expect(r).toBeLessThan(20000);
  });
  it('gamma between 10 and 100 lux is 0.7 (the sheet value, error +-0.1)', () => {
    const g = Math.log10(rOf(10) / rOf(100));
    expect(g).toBeGreaterThan(0.65);
    expect(g).toBeLessThan(0.75);
  });
  it('in the dark (0 lux) the resistance is at least 1 Mohm and never above it by an unbounded amount', () => {
    expect(ldrResistance(0, 14000, 0.7)).toBeGreaterThanOrEqual(1e6);
    expect(ldrResistance(0, 14000, 0.7)).toBeLessThanOrEqual(1.0e6 * 1.001);
  });
  it('resistance falls monotonically with light and is continuous at 1 lux', () => {
    let prev = Infinity;
    for (const lx of [0, 0.1, 1, 10, 100, 400, 2000]) {
      const r = ldrResistance(lx, 14000, 0.7);
      expect(r).toBeLessThanOrEqual(prev);
      prev = r;
    }
    expect(ldrResistance(0.99, 14000, 0.7) / ldrResistance(1.01, 14000, 0.7)).toBeLessThan(1.1);
  });
});
describe('ldr kernel fallback and cap', () => {
  it('very low light is capped at the sheet dark resistance 1 Mohm, not extrapolated above it', () => {
    expect(ldrResistance(0.01, 14000, 0.7)).toBe(1e6);
  });
  it('the ldr-lux model source with no props uses R10 14 kohm and gamma 0.7: 14 kohm at 10 lux, about 2.79 kohm at 100 lux', () => {
    expect(resolveParam({ eq: 'ldr-lux' }, { lux: 10 }, 0)).toBeCloseTo(14000, 0);
    expect(resolveParam({ eq: 'ldr-lux' }, { lux: 100 }, 0)).toBeCloseTo(14000 * Math.pow(0.1, 0.7), 0);
  });
});
describe('ldr catalog', () => {
  it('specs: 8 to 20 kohm at 10 lux, 1 Mohm min dark, 100 mW, 150 V; slider reaches 0 lux; props carry R10 and gamma', () => {
    const s = JSON.stringify(part.specs);
    expect(s).toContain('8');
    expect(s).toContain('20 kΩ');
    expect(s).toContain('model uses 14 kΩ');
    expect(s).toContain('assumption');
    expect(s).toContain('100 mW');
    expect(s).toContain('150 V');
    expect(part.defaultProps.ldrR10Ohm).toBe(14000);
    expect(part.defaultProps.ldrGamma).toBe(0.7);
    expect(part.interactiveControls?.find((c) => c.key === 'lux')?.min).toBe(0);
    expect(part.description).not.toMatch(/200\s*k/i);
  });
});
