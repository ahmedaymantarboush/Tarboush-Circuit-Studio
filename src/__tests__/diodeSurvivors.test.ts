// Follow-up to diodeIdeality.test.ts: pins the junction slope n and reference current Iref tighter, where a 5 mV window let a mutant through.
// Expected voltage is computed from the current the solver reports, so only the curve is checked.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const VT = 0.025852;
const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const dp = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!.defaultProps as Record<string, number>;

describe('bridge element at about 4 A (slope n = 1.8, not 2.0: the two differ by 12 mV here, 3.6 mV at 0.8 A)', () => {
  it('the drop follows 1.0 + 1.8 VT ln(I / 0.4 A) within 2 mV', () => {
    const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 0.9 } }, { id: 'b', kind: 'bridge-rectifier' }], [
      wire('1', ['v', 'OUT'], ['b', 'AC1']), wire('2', ['b', 'AC2'], ['g', 'GND']), wire('3', ['b', 'PLUS'], ['r', 'A']), wire('4', ['r', 'B'], ['b', 'MINUS']), wire('5', ['b', 'MINUS'], ['g', 'GND'])]), 5).tel;
    const vr = t.nodeVoltages['r:A'] as number;
    const i = vr / 0.9;
    expect(i).toBeGreaterThan(3);
    expect(Math.abs((5 - vr) - (1.0 + 1.8 * VT * Math.log(i / 0.4)))).toBeLessThan(0.002);
  });
});

describe('signal diode reference point: Vf at 5 mA, n = 1.8', () => {
  for (const kind of ['diode-1n4148', 'diode-1n4007']) {
    for (const ohms of [10000, 1000]) {
      it(`${kind} at 5 V through ${ohms} ohm follows Vf + 1.8 VT ln(I / 5 mA) within 2 mV`, () => {
        const vf = dp(kind).forwardVoltage ?? 0.7;
        const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'd', kind }], [
          wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])]), 5).tel;
        const vd = t.nodeVoltages['d:A'] as number;
        const i = (5 - vd) / ohms;
        expect(Math.abs(vd - (vf + 1.8 * VT * Math.log(i / 0.005)))).toBeLessThan(0.002);
      });
    }
  }
});

describe('optocoupler LED side: Vf 1.2 V at 20 mA, n = 1.8', () => {
  for (const ohms of [1000, 220]) {
    it(`5 V through ${ohms} ohm into pins 1A/2K follows 1.2 + 1.8 VT ln(I / 20 mA) within 2 mV`, () => {
      const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'oc', kind: 'optocoupler-pc817' }], [
        wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['oc', 'A']), wire('3', ['oc', 'K'], ['g', 'GND'])]), 5).tel;
      const vd = t.nodeVoltages['oc:A'] as number;
      const i = (5 - vd) / ohms;
      expect(Math.abs(vd - (1.2 + 1.8 * VT * Math.log(i / 0.02)))).toBeLessThan(0.002);
    });
  }
});
