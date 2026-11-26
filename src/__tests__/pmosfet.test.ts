// IRF9540N P-channel MOSFET (pins G, S, D). Before this it carried the PNP BJT behavior, which looks for pins B/C/E, so the solver threw as soon as
// the part was wired. Expected values are closed-form from the datasheet: RDS(on) 0.117 ohm at VGS = -10 V, VGS(th) -2 to -4 V (Infineon IRF9540N sheet).
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';

const V = (v: number) => ({ id: 'v', kind: 'power-5v', props: { voltage: v } });
const GND = { id: 'g', kind: 'power-gnd' };
const RL = { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } };
const Q = { id: 'q', kind: 'mosfet-irf9540' };
/** High-side switch: source on the supply, drain to a 1k load to ground, gate on `gate` ('g' = ground, 'v' = supply). */
const highSide = (supply: number, gate: 'g' | 'v') => run(circuit([V(supply), GND, RL, Q], [
  wire('1', ['v', 'OUT'], ['q', 'S']), wire('2', ['q', 'D'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']),
  wire('4', ['q', 'G'], gate === 'g' ? ['g', 'GND'] : ['v', 'OUT'])]));

describe('mosfet-irf9540 as a P-channel high-side switch', () => {
  it('gate at ground, source at 12 V (VSG 12 V): fully on, the 1k load sees 12 * 1000 / (1000 + 0.117) = 11.9986 V', () => {
    const { tel } = highSide(12, 'g');
    expect(near(tel.nodeVoltages['q:D'], 12 * 1000 / 1000.117, 0.005)).toBe(true);
    expect(near(tel.nodeVoltages['q:S'], 12, 0.001)).toBe(true);
  });
  it('gate tied to the source (VSG 0 V): off, the load sees about 0 V', () => {
    expect(Math.abs(highSide(12, 'v').tel.nodeVoltages['q:D'])).toBeLessThan(0.01);
  });
  it('gate pulled to ground with a 3 V supply: VSG 3 V is at the typical threshold, so the part is not fully on (load below 1.5 V)', () => {
    expect(highSide(3, 'g').tel.nodeVoltages['q:D']).toBeLessThan(1.5);
  });
  it('RDS(on) is the datasheet 0.117 ohm at VSG = 10 V: 10 V into a 1 ohm load leaves 10 / 1.117 = 8.953 V on the drain (1 percent)', () => {
    const { tel } = run(circuit([V(10), GND, { id: 'rl', kind: 'resistor', props: { resistance: 1 } }, Q], [
      wire('1', ['v', 'OUT'], ['q', 'S']), wire('2', ['q', 'D'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'G'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:D'], 10 / 1.117, 0.01)).toBe(true);
  });
  it('reverse conduction: the drain pin at 12 V and the source pin on the load swap roles (the more positive terminal is the source), so the load sees 12 * 1000 / 1000.117', () => {
    const { tel } = run(circuit([V(12), GND, RL, Q], [
      wire('1', ['v', 'OUT'], ['q', 'D']), wire('2', ['q', 'S'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'G'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:S'], (12 * 1000) / 1000.117, 0.001)).toBe(true);
  });
  it('triode region: at VSG = 6 V (overdrive 3 V) a 2.5 ohm load puts VSD where kp (vov VSD - VSD^2 / 2) = (12 - VSD) / 2.5, kp = 1 / (0.117 * (10 - 3)) from the datasheet RDS(on) point; drain = 12 - VSD (0.5 percent)', () => {
    // closed form: with kp = 1 / (0.117 * 7) and vov = 3 the load equation is quadratic in VSD; solved by bisection, independent of the solver
    const kp = 1 / (0.117 * 7);
    let lo = 0, hi = 3;
    for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (kp * (3 * m - (m * m) / 2) - (12 - m) / 2.5 > 0) hi = m; else lo = m; }
    const expected = 12 - (lo + hi) / 2;
    const { tel } = run(circuit([V(12), { id: 'vg', kind: 'power-5v', props: { voltage: 6 } }, GND, { id: 'rl', kind: 'resistor', props: { resistance: 2.5 } }, Q], [
      wire('1', ['v', 'OUT'], ['q', 'S']), wire('2', ['q', 'D'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'G'], ['vg', 'OUT']), wire('5', ['vg', 'GND'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:D'], expected, 0.005)).toBe(true);
    expect(12 - expected).toBeLessThan(3); // really in the triode region
  });
  it('saturation: the same VSG = 6 V into a 1 ohm load is current limited, id = kp / 2 * vov^2 = 0.5 * 1.2210 * 9 = 5.495 A, so the drain sits at 5.495 V', () => {
    const { tel } = run(circuit([V(12), { id: 'vg', kind: 'power-5v', props: { voltage: 6 } }, GND, { id: 'rl', kind: 'resistor', props: { resistance: 1 } }, Q], [
      wire('1', ['v', 'OUT'], ['q', 'S']), wire('2', ['q', 'D'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'G'], ['vg', 'OUT']), wire('5', ['vg', 'GND'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:D'], 0.5 * (1 / (0.117 * 7)) * 9, 0.005)).toBe(true);
  });
});
