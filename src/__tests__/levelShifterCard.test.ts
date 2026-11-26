// level-shifter-4ch: four BSS138 channels (gate to LV, source to LVn, drain to HVn) with a 10 kohm pull-up to LV on each LVn and to HV on each HVn
// (SparkFun BOB-12009 schematic V13). BSS138 sheet (Fairchild, as linked by SparkFun): VGS(th) 0.8 / 1.3 / 1.5 V, RDS(on) 6.0 ohm max at VGS 4.5 V, 3.5 ohm max at 10 V.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const V = (id: string, voltage: number) => ({ id, kind: 'power-5v', props: { voltage } });
const GND = { id: 'g', kind: 'power-gnd' };
const spec = COMPONENT_CATALOG.find((c) => c.kind === 'level-shifter-4ch')!.specs as Record<string, string>;

describe('level-shifter-4ch channel resistance and pull-ups', () => {
  // LV = 4.5 V so Vgs = 4.5 V with LV1 tied to ground; a 1 kohm resistor from 5 V to HV1 sees the channel as a small-signal resistor.
  const onResistance = () => {
    const v = run(circuit([V('hv', 5), V('lv', 4.5), GND, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'u', kind: 'level-shifter-4ch' }], [
      wire('1', ['hv', 'OUT'], ['u', 'HV']), wire('2', ['lv', 'OUT'], ['u', 'LV']), wire('3', ['g', 'GND'], ['u', 'GND']), wire('4', ['g', 'GND'], ['u', 'GND2']),
      wire('5', ['g', 'GND'], ['u', 'LV1']), wire('6', ['hv', 'OUT'], ['r', 'A']), wire('7', ['r', 'B'], ['u', 'HV1'])]), 5).tel.nodeVoltages['u:HV1'];
    // Thevenin of 5 V through 1k in parallel with the board's own 10k pull-up: 909.09 ohm. V = 5 * Ron / (Ron + 909.09).
    return (v * 909.0909) / (5 - v);
  };
  it('channel on-resistance at VGS 4.5 V is the sheet maximum, 6.0 ohm (not 3.5 ohm, which is the 10 V figure)', () => {
    expect(onResistance()).toBeGreaterThan(5.8);
    expect(onResistance()).toBeLessThan(6.2);
  });
  it('the HV pull-up is 10 kohm: a 10 kohm load from an idle HV1 to ground gives 2.5 V', () => {
    const v = run(circuit([V('hv', 5), V('lv', 3.3), GND, { id: 'r', kind: 'resistor', props: { resistance: 10000 } }, { id: 'u', kind: 'level-shifter-4ch' }], [
      wire('1', ['hv', 'OUT'], ['u', 'HV']), wire('2', ['lv', 'OUT'], ['u', 'LV']), wire('3', ['g', 'GND'], ['u', 'GND']), wire('4', ['g', 'GND'], ['u', 'GND2']),
      wire('5', ['u', 'HV1'], ['r', 'A']), wire('6', ['r', 'B'], ['g', 'GND'])]), 5).tel.nodeVoltages['u:HV1'];
    expect(v).toBeGreaterThan(2.45);
    expect(v).toBeLessThan(2.55);
  });
});
describe('level-shifter-4ch threshold (typical VGS(th) 1.3 V; the sheet spread is 0.8 to 1.5 V, so this pins the typical value)', () => {
  const hv1 = (lv1: number) => run(circuit([V('hv', 5), V('lv', 3.3), V('d', lv1), GND, { id: 'u', kind: 'level-shifter-4ch' }], [
    wire('1', ['hv', 'OUT'], ['u', 'HV']), wire('2', ['lv', 'OUT'], ['u', 'LV']), wire('3', ['d', 'OUT'], ['u', 'LV1']),
    wire('4', ['g', 'GND'], ['u', 'GND']), wire('5', ['g', 'GND'], ['u', 'GND2'])]), 5).tel.nodeVoltages['u:HV1'];
  it('LV1 at 2.25 V (VGS 1.05 V, below the typical threshold): channel off, HV1 stays at 5 V', () => { expect(hv1(2.25)).toBeGreaterThan(4.9); });
  it('LV1 at 1.9 V (VGS 1.4 V, above the typical 1.3 V): channel on, HV1 pulled down near LV1', () => { expect(hv1(1.9)).toBeLessThan(2.5); });
  it('LV1 at 1.6 V (VGS 1.7 V, above the 1.5 V maximum threshold): channel on, HV1 pulled down near LV1', () => { expect(hv1(1.6)).toBeLessThan(2.5); });
});
describe('catalog specs follow the sheets', () => {
  it('four channels, 10 kohm pull-ups, BSS138 threshold and on-resistance as on the sheet', () => {
    expect(spec.Channels).toBe('4 bidirectional');
    expect(spec.PullUps).toBe('10 kΩ to LV and to HV on every channel');
    expect(spec.BSS138).toBe('VGS(th) 0.8 to 1.5 V, RDS(on) 6.0 Ω max at VGS 4.5 V');
    expect(spec.LowSide).toBeUndefined();
    expect(spec.HighSide).toBeUndefined();
  });
});
