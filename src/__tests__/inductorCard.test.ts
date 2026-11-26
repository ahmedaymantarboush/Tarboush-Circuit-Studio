// inductor: an ideal inductor (v = L di/dt, no DCR, no saturation). The catalog prop is inductanceUh (microhenries); catalog specs follow the Bourns SRN6045-101M row.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const rl = (props: Record<string, unknown>) => (run(circuit([V5, GND, { id: 'l', kind: 'inductor', props }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [
  wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 5, 0.001).trace[0].nodeVoltages as Record<string, number>)['r:A'];
const spec = COMPONENT_CATALOG.find((c) => c.kind === 'inductor')!.specs as Record<string, string>;

describe('inductor, microhenry prop', () => {
  it('inductanceUh 100000 (100 mH) with 100 ohm: resistor node 63 percent of 5 V at 1 ms (tau 1 ms)', () => { expect(rl({ inductanceUh: 100000 })).toBeGreaterThan(3.0); expect(rl({ inductanceUh: 100000 })).toBeLessThan(3.3); });
  it('the default 100 uH (tau 1 us) is settled to 5 V at 1 ms', () => { expect(rl({})).toBeGreaterThan(4.95); });
  it('inductanceMh still overrides inductanceUh', () => { expect(rl({ inductanceMh: 100, inductanceUh: 1 })).toBeLessThan(3.3); });
});
describe('catalog specs follow the Bourns SRN6045-101M row', () => {
  it('100 uH +/-20 percent, DCR 0.494 ohm max, Irms 0.7 A, Isat 0.8 A', () => {
    expect(spec.Inductance).toBe('100 µH ±20 %');
    expect(spec.DCR).toBe('0.494 Ω max');
    expect(spec.Irms).toBe('0.7 A');
    expect(spec.Isat).toBe('0.8 A');
  });
});
