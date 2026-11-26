// optocoupler-pc817: LED junction (Vf 1.2 V typ at IF 20 mA, PC817X sheet) driving a base-less phototransistor modelled as a collector resistance,
// IC = CTR x IF with CTR 100 percent (the sheet range is 50 to 600 percent at IF 5 mA). Pins: 1 anode, 2 cathode, 3 emitter, 4 collector.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'optocoupler-pc817')!;
const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohm: number) => ({ id, kind: 'resistor', props: { resistance: ohm } });
/** 5 V through rIn into the LED; the collector is fed from 5 V through rLoad, the emitter to ground. */
const rig = (rIn: number, rLoad: number) => run(circuit([V5, GND, R('ri', rIn), R('rl', rLoad), { id: 'oc', kind: 'optocoupler-pc817' }], [
  wire('1', ['v', 'OUT'], ['ri', 'A']), wire('2', ['ri', 'B'], ['oc', 'A']), wire('3', ['oc', 'K'], ['g', 'GND']),
  wire('4', ['v', 'OUT'], ['rl', 'A']), wire('5', ['rl', 'B'], ['oc', 'C']), wire('6', ['oc', 'E'], ['g', 'GND'])]), 5).tel.nodeVoltages;

describe('PC817 input LED', () => {
  it('Vf is 1.2 V (sheet typ) at IF 20 mA, within 15 mV, and below the 1.4 V sheet maximum', () => {
    const v = rig(190, 1e9);
    const vf = v['oc:A'] - v['oc:K'];
    expect(vf).toBeGreaterThan(1.185);
    expect(vf).toBeLessThan(1.215);
    expect(vf).toBeLessThan(1.4);
  });
});
describe('PC817 phototransistor', () => {
  it('at IF about 5 mA the collector current is in the sheet range 2.5 to 30 mA and equals CTR 100 percent x IF', () => {
    const v = rig(770, 470);
    const iF = (5 - v['oc:A']) / 770;
    const iC = (5 - v['oc:C']) / 470;
    expect(iC * 1000).toBeGreaterThan(2.5);
    expect(iC * 1000).toBeLessThan(30);
    expect(iC / iF).toBeGreaterThan(0.95);
    expect(iC / iF).toBeLessThan(1.05);
  });
  it('LED off: collector leakage only, the collector sits at the 5 V supply', () => { expect(rig(1e9, 1000)['oc:C']).toBeGreaterThan(4.99); });
  // Known gap: the sheet gives VCE(sat) 0.1 V typ, 0.2 V max at IF 20 mA, IC 1 mA. The model is a pure resistance, so it reaches about 15 mV there.
  it.fails('known gap: VCE(sat) at IF 20 mA and IC 1 mA is at least the 0.1 V typical', () => {
    const v = rig(190, 4800);
    expect(v['oc:C']).toBeGreaterThan(0.1);
  });
});
describe('PC817 pins and catalog specs', () => {
  it('pin ids and labels follow the sheet: 1 anode, 2 cathode, 3 emitter, 4 collector', () => {
    const lab = Object.fromEntries(part.pins.map((p) => [p.id, p.label]));
    expect(lab).toEqual({ A: '1 Anode', K: '2 Cathode', E: '3 Emitter', C: '4 Collector' });
  });
  it('isolation 5000 Vrms and CTR 50 to 600 percent as on the PC817X sheet', () => {
    expect((part.specs as Record<string, string>).Isolation).toBe('5000 Vrms');
    expect((part.specs as Record<string, string>).CTR).toBe('50–600% (IF 5 mA)');
  });
});
