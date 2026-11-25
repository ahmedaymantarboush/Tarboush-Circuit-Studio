// p0/solver-core (Simulation team). Tests first; each letter lands with its tests.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };

describe('A: true voltage-source rows', () => {
  it('ideal 5 V source across 1 ohm holds 5 V (no fake 0.5 ohm drop)', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 5, 0.001)).toBe(true);
  });

  it('reports real source branch current: 5 V across 1k -> 5 mA', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.sourceCurrentsMa?.['v'] ?? NaN, 5, 0.01)).toBe(true);
  });

  it('parallel identical sources on one net stay at the source voltage', () => {
    const { tel } = run(circuit([V5, { id: 'v2', kind: 'power-5v', props: { voltage: 5 } }, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['v2', 'OUT'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 5, 0.001)).toBe(true);
  });

  it('dividers and SDK parts still solve correctly on the new matrix', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r1', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'r2', kind: 'resistor', props: { resistance: 3e3 } }], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r1:B'], 5 * 3 / 13, 0.005)).toBe(true);
  });
});
