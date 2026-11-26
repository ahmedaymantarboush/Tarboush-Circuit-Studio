// inductor: an ideal inductor (v = L di/dt, no DCR, no saturation). The catalog prop is inductanceUh (microhenries); catalog specs follow the Bourns SRN6045-101M row.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';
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

// Closed form: i(t) = (V/R)(1 - exp(-t R/L)), so the resistor node is V (1 - exp(-t/tau)), tau = L/R.
const rlTrace = (props: Record<string, unknown>, steps: number, dt: number) => run(circuit([V5, GND, { id: 'l', kind: 'inductor', props }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [
  wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), steps, dt).trace.map((t) => (t.nodeVoltages as Record<string, number>)['r:A']);
describe('inductor transient follows the closed-form RL curve', () => {
  for (const [name, props] of [['inductanceUh 100000', { inductanceUh: 100000 }], ['inductanceMh 100 (overrides inductanceUh)', { inductanceMh: 100, inductanceUh: 1 }]] as const) {
    it(`${name}: tau 1 ms, h 0.1 ms: step 1 (0.1 ms) is 5 (1 - exp(-0.1)) = 0.476 V and step 10 (1 ms) is 5 (1 - 1/e) = 3.161 V, both within 0.5 percent`, () => {
      const v = rlTrace(props as Record<string, unknown>, 10, 1e-4);
      expect(Math.abs(v[0] - 5 * (1 - Math.exp(-0.1))) / (5 * (1 - Math.exp(-0.1)))).toBeLessThan(0.005);
      expect(Math.abs(v[9] - 5 * (1 - Math.exp(-1))) / (5 * (1 - Math.exp(-1)))).toBeLessThan(0.005);
    });
  }
  it('operating point: the inductor is a 0.25 ohm short, so the resistor node is 5 x 100 / 100.25 = 4.9875 V, and the next transient steps start from that current (no jump)', () => {
    const p: any = circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceUh: 100000 } }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]);
    const mem = createSpiceMemory();
    const op: any = solveCircuitElectricalNetwork(p, {}, mem, 0.001, [], [], { dcOp: true });
    expect(op.nodeVoltages['r:A']).toBeCloseTo(4.9875, 2);
    for (let i = 0; i < 3; i++) {
      const t: any = solveCircuitElectricalNetwork(p, {}, mem, 0.001, [], []);
      expect(t.nodeVoltages['r:A']).toBeCloseTo(4.9875, 1);
    }
  });
  it('a small inductor is not rounded up: 0.2 mH (tau 2 us) with h = 10 us has reached 4.9 V on the first step (a 1 mH floor would give about 3.2 V)', () => {
    expect(rlTrace({ inductanceMh: 0.2 }, 3, 1e-5)[0]).toBeGreaterThan(4.9);
  });
});
