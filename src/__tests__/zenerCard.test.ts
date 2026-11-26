// diode-zener-5v1 (Vishay 1N4733A): VZ 5.1 V NOM at IZT 49 mA, ZZT 7 ohm typ at 49 mA, IZM 178 mA, Ptot 1300 mW, VF 1.2 V max at 200 mA (Vishay 85816, 1N4728A to 1N4761A).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'diode-zener-5v1')!;
/** 12 V through r into the cathode; returns the cathode voltage and the zener current in mA. */
const reverse = (r: number) => {
  const v = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 12 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: r } }, { id: 'z', kind: 'diode-zener-5v1' }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['z', 'K']), wire('3', ['z', 'A'], ['g', 'GND'])])).tel.nodeVoltages['z:K'];
  return { v, mA: ((12 - v) / r) * 1000 };
};
describe('zener 1N4733A reverse breakdown', () => {
  it('at the test current IZT (about 49 mA) the voltage is VZ 5.1 V within 0.05 V', () => {
    const x = reverse(141);
    expect(x.mA).toBeGreaterThan(47);
    expect(x.mA).toBeLessThan(51);
    expect(x.v).toBeGreaterThan(5.05);
    expect(x.v).toBeLessThan(5.15);
  });
  it('dynamic resistance between 25 mA and 49 mA is ZZT 7 ohm typ, within 1 ohm', () => {
    const a = reverse(141);
    const b = reverse(280);
    const rz = ((a.v - b.v) / (a.mA - b.mA)) * 1000;
    expect(rz).toBeGreaterThan(6);
    expect(rz).toBeLessThan(8);
  });
});
describe('zener knee below VZ', () => {
  it('5.0 V through 1 kohm: the knee at 4.757 V (VZ - IZT x ZZT) conducts about 0.24 mA, the cathode sits at about 4.76 V, not at 5.0 V', () => {
    const v = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'z', kind: 'diode-zener-5v1' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['z', 'K']), wire('3', ['z', 'A'], ['g', 'GND'])])).tel.nodeVoltages['z:K'];
    expect(v).toBeGreaterThan(4.75);
    expect(v).toBeLessThan(4.77);
    const mA = (5 - v) / 1000 * 1000;
    expect(mA).toBeGreaterThan(0.2);
    expect(mA).toBeLessThan(0.3);
  });
  it('below the knee (4.0 V through 1 kohm) the zener is off: the cathode is at the supply and leakage is negligible', () => {
    const v = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 4 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'z', kind: 'diode-zener-5v1' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['z', 'K']), wire('3', ['z', 'A'], ['g', 'GND'])])).tel.nodeVoltages['z:K'];
    expect(v).toBeGreaterThan(3.99);
  });
});
describe('zener forward and catalog', () => {
  it('forward at about 200 mA stays at or below the sheet maximum VF 1.2 V', () => {
    const v = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 21 } }, { id: 'z', kind: 'diode-zener-5v1' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['z', 'A']), wire('3', ['z', 'K'], ['g', 'GND'])])).tel.nodeVoltages['z:A'];
    expect(v).toBeLessThan(1.2);
    expect(v).toBeGreaterThan(0.6);
  });
  it('catalog specs: VZ 5.1 V at 49 mA, Ptot 1300 mW (not 1 W), IZM 178 mA', () => {
    const s = part.specs as Record<string, string>;
    expect(s.Vz).toBe('5.1 V nom. at 49 mA (±5 %)');
    expect(s.Power).toBe('1300 mW (Ptot, leads at ambient)');
    expect(s.Izm).toBe('178 mA max');
  });
});
