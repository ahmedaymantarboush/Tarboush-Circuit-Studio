// Linear regulators are not ideal sources: the output cannot exceed Vin - dropout and needs a ground pin. Dropout values: ST L7805 datasheet
// (Vd = 2 V typ at 1 A, Table 10 L7805C) and AMS1117 datasheet (1.1 V typ, 1.3 V max at 0.8 A). The model uses the typical value at rated current.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, near, run, wire } from './golden/harness';

const reg = (kind: string, vin: number, gnd: boolean) => run(circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: vin } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'u', kind }],
  [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'OUT'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND']), ...(gnd ? [wire('5', ['u', 'GND'], ['g', 'GND'])] : [])]), 3).tel;

describe('linear regulator dropout and ground', () => {
  it('7805 with 12 V in holds 5.0 V', () => expect(near(reg('reg-7805', 12, true).nodeVoltages['u:OUT'], 5, 0.002)).toBe(true));
  it('7805 with 6 V in gives Vin - 2 V = 4.0 V, with 3 V in gives 1.0 V (never above the input)', () => {
    expect(near(reg('reg-7805', 6, true).nodeVoltages['u:OUT'], 4, 0.005)).toBe(true);
    expect(near(reg('reg-7805', 3, true).nodeVoltages['u:OUT'], 1, 0.005)).toBe(true);
  });
  it('AMS1117-3.3 with 5 V in holds 3.3 V, with 4 V in gives 4 - 1.1 = 2.9 V, with 3 V in gives 1.9 V', () => {
    expect(near(reg('reg-ams1117-3v3', 5, true).nodeVoltages['u:OUT'], 3.3, 0.002)).toBe(true);
    expect(near(reg('reg-ams1117-3v3', 4, true).nodeVoltages['u:OUT'], 2.9, 0.005)).toBe(true);
    expect(near(reg('reg-ams1117-3v3', 3, true).nodeVoltages['u:OUT'], 1.9, 0.005)).toBe(true);
  });
  it('input below set voltage + dropout raises a dropout warning; enough input does not', () => {
    expect(reg('reg-7805', 6, true).faults.find((x: any) => x.id === 'regulator-dropout-u')?.severity).toBe('warning');
    expect(reg('reg-7805', 12, true).faults.some((x: any) => x.id === 'regulator-dropout-u')).toBe(false);
  });
  it('GND pin not wired: no output (0 V) and a critical regulator-no-ground fault, instead of a made-up 5 V', () => {
    const t = reg('reg-7805', 12, false);
    expect(Math.abs(t.nodeVoltages['u:OUT'])).toBeLessThan(0.01);
    expect(t.faults.find((x: any) => x.id === 'regulator-no-ground-u')?.severity).toBe('critical');
    expect(reg('reg-7805', 12, true).faults.some((x: any) => x.id === 'regulator-no-ground-u')).toBe(false);
  });
  it('LM317 (no GND pin, ADJ not modelled): still outputs, no bogus no-ground fault, and a loud fixed-ADJ warning', () => {
    const tl = reg('reg-lm317', 12, false);
    expect(near(tl.nodeVoltages['u:OUT'], 3.3, 0.01)).toBe(true);
    expect(tl.faults.some((f: any) => f.id === 'regulator-no-ground-u')).toBe(false);
    expect(tl.faults.find((f: any) => f.id === 'regulator-fixed-adj-u')?.severity).toBe('warning');
    expect(reg('reg-7805', 12, true).faults.some((f: any) => f.id === 'regulator-fixed-adj-u')).toBe(false);
  });
  it('reg-7805 leads are IN, GND, OUT in TO-220 order (ST L78 Figure 2 labels INPUT, GROUND, OUTPUT)', () => {
    const pins = COMPONENT_CATALOG.find((p) => p.kind === 'reg-7805')!.pins.slice().sort((a, b) => (a.side === b.side ? a.offset - b.offset : a.side === 'left' ? -1 : 1));
    expect(pins.map((p) => p.id)).toEqual(['IN', 'GND', 'OUT']);
  });
});
