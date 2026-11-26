// Frames shorter than 64 us (the LTE loop splits a frame down to dt/64) must still follow the closed-form RL and RC curves.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const rl = (steps: number, dt: number) => run(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceUh: 1000 } }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [
  wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), steps, dt).trace.map((t) => (t.nodeVoltages as Record<string, number>)['r:A']);
const rc = (steps: number, dt: number, ohms = 1000, uf = 0.01) => run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: uf } }], [
  wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]), steps, dt).trace.map((t) => (t.nodeVoltages as Record<string, number>)['c:A']);
const exact = (tauSec: number, n: number, dt: number) => 5 * (1 - Math.exp(-(n * dt) / tauSec));

describe.each([2e-6, 1e-5])('frame of %s s', (dt) => {
  it('RL, tau 10 us: steps 1, 5 and 10 are within 1 percent of 5 (1 - exp(-t/tau))', () => {
    const v = rl(10, dt);
    for (const n of [1, 5, 10]) expect(Math.abs(v[n - 1] - exact(10e-6, n, dt)) / exact(10e-6, n, dt)).toBeLessThan(0.01);
  });
  it('RC, tau 10 us (1 k, 10 nF): steps 1, 5 and 10 are within 1 percent of 5 (1 - exp(-t/tau))', () => {
    const v = rc(10, dt);
    for (const n of [1, 5, 10]) expect(Math.abs(v[n - 1] - exact(10e-6, n, dt)) / exact(10e-6, n, dt)).toBeLessThan(0.01);
  });
  it('RC with a large capacitor, tau 10 us (10 ohm, 1 uF): the companion conductance is not capped at 1 S, steps 1, 5 and 10 within 1 percent', () => {
    const v = rc(10, dt, 10, 1);
    for (const n of [1, 5, 10]) expect(Math.abs(v[n - 1] - exact(10e-6, n, dt)) / exact(10e-6, n, dt)).toBeLessThan(0.01);
  });
});
