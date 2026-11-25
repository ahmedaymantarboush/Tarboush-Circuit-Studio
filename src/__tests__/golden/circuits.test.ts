// Golden circuits: expected values are closed-form physics (Ohm, RC, diode drop), NOT copies of simulator output.
// Cases the solver gets wrong today are `it.fails`: the gate stays green, the gap stays visible, and the test
// turns red the moment someone fixes the solver, which tells them to flip it to a plain `it`.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './harness';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });

describe('golden: linear DC (should pass today)', () => {
  it('divider 10k/10k from 5 V gives 2.5 V', () => {
    const { tel } = run(circuit([V5, GND, R('r1', 1e4), R('r2', 1e4)], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r1:B'], 2.5, 0.01)).toBe(true);
  });

  it('divider 1k/3k from 5 V gives 3.75 V (unequal ratio)', () => {
    const { tel } = run(circuit([V5, GND, R('r1', 1e3), R('r2', 3e3)], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r1:B'], 3.75, 0.01)).toBe(true);
  });

  it('LED + 220 ohm from 5 V (Vf 2.0): current within 5 percent of (5-2)/220 = 13.6 mA', () => {
    const { tel } = run(circuit([V5, GND, R('r', 220), { id: 'l', kind: 'led-red' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]));
    expect(near(tel.componentStates.l.currentMa, 13.64, 0.05)).toBe(true);
  });

  it('LED with a 5 mA limit and a 220 ohm resistor raises an overcurrent fault; a 40 mA limit does not', () => {
    const mk = (maxCurrentMa: number) => run(circuit([V5, GND, R('r', 220), { id: 'l', kind: 'led-red', props: { maxCurrentMa } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])])).tel.faults;
    expect(mk(5).some((f) => f.id.startsWith('led-overcurrent'))).toBe(true);
    expect(mk(40).some((f) => f.id.startsWith('led-overcurrent'))).toBe(false);
  });

  it('a 5 V source wired straight to GND reports a critical short', () => {
    const { tel } = run(circuit([V5, GND], [wire('1', ['v', 'OUT'], ['g', 'GND'])]));
    expect(tel.faults.some((f) => f.severity === 'critical')).toBe(true);
  });
});

describe('golden: transient (should pass within tolerance today)', () => {
  it('RC charge, R=10k C=10uF (tau 0.1 s): within 5 percent of 5(1-e^(-t/tau)) at 0.2 s, 0.4 s, 1 s', () => {
    const { trace } = run(circuit([V5, GND, R('r', 1e4), { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]), 50, 0.02);
    for (const frame of [10, 20, 50]) {
      const t = frame * 0.02;
      expect(near(trace[frame - 1].nodeVoltages['c:A'], 5 * (1 - Math.exp(-t / 0.1)), 0.05), `t=${t}`).toBe(true);
    }
  });
});

// ---- Known solver gaps. Each is a real bug found in review (spiceSolver.ts at 192e9ea). ----
describe('golden: KNOWN GAPS (it.fails = wrong today; fix the solver, then change to it)', () => {
  it.fails('ideal 5 V source across 1 ohm sits at 5 V (solver adds a fake 0.5 ohm source resistance: gives 3.33 V)', () => {
    const { tel } = run(circuit([V5, GND, R('r', 1)], [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 5, 0.01)).toBe(true);
  });

  it.fails('NPN 2N2222, 5 V, 100k base, 1k collector: transistor saturates (Vc < 0.4 V, Vb about 0.7 V). Solver models base-emitter as 1k and stays off', () => {
    const { tel } = run(circuit([V5, GND, R('rb', 1e5), R('rc', 1e3), { id: 'q', kind: 'bjt-2n2222' }], [
      wire('1', ['v', 'OUT'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['v', 'OUT'], ['rc', 'A']),
      wire('4', ['rc', 'B'], ['q', 'C']), wire('5', ['q', 'E'], ['g', 'GND'])]), 3);
    expect(tel.nodeVoltages['q:C']).toBeLessThan(0.4);
    expect(near(tel.nodeVoltages['q:B'], 0.7, 0.15)).toBe(true);
  });

  it.fails('LM358 voltage follower of a 2.5 V divider outputs 2.5 V (solver gives 3.24 V: gain 100 plus 2.5 V offset, no feedback solve)', () => {
    const { tel } = run(circuit([V5, GND, R('ra', 1e4), R('rb', 1e4), { id: 'o', kind: 'lm358' }], [
      wire('1', ['v', 'OUT'], ['ra', 'A']), wire('2', ['ra', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND']),
      wire('4', ['ra', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1-'], ['o', 'OUT1']), wire('6', ['v', 'OUT'], ['o', 'VCC']), wire('7', ['g', 'GND'], ['o', 'GND'])]), 10);
    expect(near(tel.nodeVoltages['o:OUT1'], 2.5, 0.02)).toBe(true);
  });

  it.fails('diode 1N4007 + 1k from 5 V: current near (5-0.7)/1k = 4.3 mA within 1 percent (solver piecewise model gives 4.21, 2 percent low)', () => {
    const { tel } = run(circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, R('r', 1e3)], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 4.3, 0.01)).toBe(true);
  });

  it.fails('RL step: L=100 mH, R=100 ohm from 5 V (tau 1 ms): inductor current at 1 ms is 63 percent of 50 mA (inductor is a static 0.25 ohm resistor today)', () => {
    const { trace } = run(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceMh: 100 } }, R('r', 100)], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 5, 0.001);
    // after 1 ms the resistor node should be 5*(1-e^-1)=3.16 V, not an instant 5 V
    expect(near(trace[0].nodeVoltages['r:A'], 3.16, 0.05)).toBe(true);
  });
});
