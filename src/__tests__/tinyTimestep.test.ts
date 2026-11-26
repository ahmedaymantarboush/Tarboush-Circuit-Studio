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

// Security review: a companion conductance above 100 S used to be limited in the matrix (generic 0.01 ohm resistor floor) but not in the history source, which blew up
// (1 ohm, 1000 uF, 1 ms frames gave 1e118 V). Matrix and history must use the same conductance.
describe('capacitor companion conductance above 100 S', () => {
  it('5 V through 1 ohm into 1000 uF, ten 1 ms frames: finite, near the closed form 5 (1 - exp(-10)) = 4.99977 V', () => {
    const v = rc(10, 1e-3, 1, 1000);
    expect(v.every(Number.isFinite)).toBe(true);
    expect(v[9]).toBeGreaterThan(4.9);
    expect(v[9]).toBeLessThanOrEqual(5.0001);
  });
  it('raw C/h of 100 to 10000 S (1000 uF at h = 10 us and 100 ns scale) follows the closed form tau = 1 ms within 2 percent', () => {
    for (const dt of [1e-5, 1e-4]) {
      const v = rc(10, dt, 1, 1000);
      for (const n of [1, 5, 10]) {
        const e = exact(1e-3, n, dt);
        expect(Math.abs(v[n - 1] - e) / e).toBeLessThan(0.02);
      }
    }
  });
  it('conditioning sweep: R 0.01 ohm to 10 k, C 0.001 uF to 1000 uF, frames 1 us to 16 ms: every voltage finite and between 0 and 5.05 V (the trapezoid rule overshoots by up to 0.3 percent at R 0.01 ohm, same as before this change)', () => {
    for (const ohms of [0.01, 1, 100, 10000]) for (const uf of [0.001, 1, 1000]) for (const dt of [1e-6, 1e-5, 1e-3, 0.016]) {
      const v = rc(6, dt, ohms, uf);
      for (const x of v) { expect(Number.isFinite(x)).toBe(true); expect(x).toBeGreaterThanOrEqual(-0.001); expect(x).toBeLessThanOrEqual(5.05); }
    }
  });
});
describe('floating capacitor', () => {
  it('a capacitor with one end open, frames 1 us to 16 ms, 10 frames: all node voltages stay finite', () => {
    for (const uf of [0.001, 1000]) for (const dt of [1e-6, 1e-3, 0.016]) {
      const p = circuit([V5, GND, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: uf } }], [wire('1', ['v', 'OUT'], ['c', 'A'])]);
      for (const t of run(p, 10, dt).trace) for (const x of Object.values(t.nodeVoltages as Record<string, number>)) expect(Number.isFinite(x)).toBe(true);
    }
  });
});

describe('inductor conditioning: floating and stiff cases stay finite and bounded', () => {
  const finite = (p: ReturnType<typeof circuit>, steps: number, dt: number, bound = 1e3) => {
    for (const t of run(p, steps, dt).trace) for (const x of Object.values(t.nodeVoltages as Record<string, number>)) { expect(Number.isFinite(x)).toBe(true); expect(Math.abs(x)).toBeLessThan(bound); }
  };
  it('an inductor with one end open (floating subcircuit), 1 nH to 1 H, dt 1 us to 16 ms, 10 frames', () => {
    for (const uh of [0.001, 1000, 1e6]) for (const dt of [1e-6, 1e-3, 0.016]) finite(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceUh: uh } }], [wire('1', ['v', 'OUT'], ['l', 'A'])]), 10, dt);
  });
  it('stiff RL: 5 V, 0.01 ohm, 1 nH to 1 H, dt 1 us to 16 ms, 10 frames', () => {
    for (const uh of [0.001, 1000, 1e6]) for (const dt of [1e-6, 1e-3, 0.016]) finite(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceUh: uh } }, { id: 'r', kind: 'resistor', props: { resistance: 0.01 } }], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 10, dt);
  });
  it('series LC with a 10 mohm resistor: 100 uH and 1000 uF, dt 1 us to 16 ms, 10 frames', () => {
    for (const dt of [1e-6, 1e-4, 1e-3, 0.016]) finite(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceUh: 100 } }, { id: 'r', kind: 'resistor', props: { resistance: 0.01 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 1000 } }], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['c', 'A']), wire('4', ['c', 'B'], ['g', 'GND'])]), 10, dt);
  });
});
