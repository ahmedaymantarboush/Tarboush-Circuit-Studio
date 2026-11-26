// LM358 behavioural model goldens: closed-form op-amp relations plus the datasheet output swing (high rail VS - 1.5 V).
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './harness';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });

/** Non-inverting amplifier: 1.25 V from a 3k/1k divider on IN1+, gain 1 + Rf/Rg. */
const nonInverting = (rf: number, rg: number) => circuit([V5, GND, R('ra', 3e3), R('rb', 1e3), R('rf', rf), R('rg', rg), { id: 'o', kind: 'lm358' }], [
  wire('1', ['v', 'OUT'], ['ra', 'A']), wire('2', ['ra', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND']), wire('4', ['ra', 'B'], ['o', 'IN1+']),
  wire('5', ['o', 'OUT1'], ['rf', 'A']), wire('6', ['rf', 'B'], ['o', 'IN1-']), wire('7', ['o', 'IN1-'], ['rg', 'A']), wire('8', ['rg', 'B'], ['g', 'GND']),
  wire('9', ['v', 'OUT'], ['o', 'VCC']), wire('10', ['g', 'GND'], ['o', 'GND'])]);

describe('golden: LM358 non-inverting amplifier', () => {
  it('gain 2 (Rf = Rg = 10k) from 1.25 V gives 2.5 V, inside the output swing', () => {
    const { tel } = run(nonInverting(1e4, 1e4), 10);
    expect(near(tel.nodeVoltages['o:OUT1'], 2.5, 0.01)).toBe(true);
  });

  it('gain 11 (Rf = 100k, Rg = 10k) would want 13.75 V: output stops at the datasheet high swing, Vcc - 1.5 V = 3.5 V', () => {
    const { tel } = run(nonInverting(1e5, 1e4), 10);
    expect(near(tel.nodeVoltages['o:OUT1'], 3.5, 0.01, 0.02)).toBe(true);
  });

  it('inputs sit at the same voltage with negative feedback (virtual short, gain 1e5 model)', () => {
    const { tel } = run(nonInverting(1e4, 1e4), 10);
    expect(Math.abs(tel.nodeVoltages['o:IN1+'] - tel.nodeVoltages['o:IN1-'])).toBeLessThan(1e-3);
  });
});
