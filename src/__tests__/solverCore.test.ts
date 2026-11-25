// p0/solver-core (Simulation team). Tests first; each letter lands with its tests.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';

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

describe('B: Newton-Raphson loop + Shockley junctions', () => {
  // Hand-computed Shockley operating points. The model is pinned through (reference current, catalog Vf):
  // diode n=1.8 at 5 mA, LED n=2 at 15 mA, VT=0.025852. Diode: Is=5.00e-10, 5V/1k -> Vd=0.7425 V; LED Is=4.33e-18 -> Vf=1.8477 V at 14.33 mA.
  it('solves a 1N4007 at its Shockley point (5 V, 1k): Vd = 0.7425 V, not a 0.75 V clamp', () => {
    const { tel } = run(circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['d:K'], 5 - 0.7425, 0, 0.002)).toBe(true);
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
  });

  it('solves a red LED at its Shockley point (5 V, 220 ohm): I = 14.33 mA, Vf = 1.848 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'l', kind: 'led-red' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['l:A'], 1.8477, 0, 0.003)).toBe(true);
    expect(near(tel.componentStates['l']?.currentMa ?? NaN, 14.33, 0, 0.05)).toBe(true);
  });

  it('reverse-biased diode blocks: anode sits at ~0 V through the resistor', () => {
    const { tel } = run(circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'K']), wire('3', ['d', 'A'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['d:K'], 5, 0, 0.01)).toBe(true);
    expect(near(tel.nodeVoltages['d:A'], 0, 0, 0.005)).toBe(true);
  });

  it('pnjlim carries a stiff junction (9 V, 1 ohm) to convergence without a fault', () => {
    const v9 = { id: 'v', kind: 'power-5v', props: { voltage: 9 } };
    const { tel } = run(circuit([v9, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])]));
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
    expect(near(tel.nodeVoltages['d:A'], 1.0926, 0, 0.02)).toBe(true);
  });

  it('raises an explicit non-convergence fault when iterations are exhausted', () => {
    const proj = circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]);
    const tel = solveCircuitElectricalNetwork(proj, {}, createSpiceMemory(), 0.02, [], [], { maxIterations: 1 });
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(true);
  });
});
