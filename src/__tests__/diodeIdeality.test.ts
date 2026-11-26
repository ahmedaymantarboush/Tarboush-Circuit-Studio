// Shockley slope and reference point of the junction build: V = Vf + n VT ln(I / Iref), n = 2.0 for LEDs and 1.8 for diodes, Iref = 15 mA (LED) or 400 mA (bridge element).
// The expected voltage is computed from the current the solver itself reports, so the test checks the curve, not one operating point.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const VT = 0.025852;
const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };

describe('LED curve: red LED, Vf 1.85 V at 15 mA, n = 2.0', () => {
  for (const ohms of [20000, 2000, 200]) {
    it(`5 V through ${ohms} ohm: the LED voltage follows 1.85 + 2.0 VT ln(I / 15 mA) within 5 mV`, () => {
      const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'd', kind: 'led-red' }], [
        wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])]), 5).tel;
      const vd = t.nodeVoltages['d:A'] as number;
      const i = (5 - vd) / ohms;
      expect(Math.abs(vd - (1.85 + 2.0 * VT * Math.log(i / 0.015)))).toBeLessThan(0.005);
    });
  }
});

describe('bridge element: Vf 1.0 V at 400 mA, n = 1.8', () => {
  it('about 0.8 A through one element: the drop follows 1.0 + 1.8 VT ln(I / 0.4 A) within 5 mV (1.032 V)', () => {
    const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 4.9 } }, { id: 'b', kind: 'bridge-rectifier' }], [
      wire('1', ['v', 'OUT'], ['b', 'AC1']), wire('2', ['b', 'AC2'], ['g', 'GND']), wire('3', ['b', 'PLUS'], ['r', 'A']), wire('4', ['r', 'B'], ['b', 'MINUS']), wire('5', ['b', 'MINUS'], ['g', 'GND'])]), 5).tel;
    const vr = t.nodeVoltages['r:A'] as number;
    const i = vr / 4.9;
    expect(Math.abs((5 - vr) - (1.0 + 1.8 * VT * Math.log(i / 0.4)))).toBeLessThan(0.005);
  });
});
