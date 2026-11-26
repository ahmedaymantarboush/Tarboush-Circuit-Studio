// Parts the coverage classifier used to list as visual-only although the solver handles them. Each test wires a real circuit and checks the
// result against hand maths, so the 'electrical' level in partCoverage.ts has evidence per part.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { circuit, near, run, wire } from './golden/harness';

const V = (id: string, v: number) => ({ id, kind: 'power-5v', props: { voltage: v } });
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, r: number) => ({ id, kind: 'resistor', props: { resistance: r } });

describe('optocoupler-pc817', () => {
  const opto = (ledOn: boolean) => {
    const w = [wire('1', ['v', 'OUT'], ['rf', 'A']), wire('2', ['rf', 'B'], ['u', 'A']), wire('3', ['u', 'K'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rc', 'A']), wire('5', ['rc', 'B'], ['u', 'C']), wire('6', ['u', 'E'], ['g', 'GND'])];
    if (!ledOn) w.shift();
    return run(circuit([V('v', 5), GND, R('rf', 190), R('rc', 1000), { id: 'u', kind: 'optocoupler-pc817' }], w), 5).tel.nodeVoltages;
  };
  it('LED side from 5 V through 190 ohm (IF about 20 mA, the sheet condition) drops the 1.2 V forward voltage (PC817 sheet VF typ 1.2 V) and saturates the output: C near 0 V', () => {
    const n = opto(true);
    expect(near(n['u:A'], 1.2, 0.02)).toBe(true);
    expect(n['u:C']).toBeLessThan(0.5);
  });
  it('LED side unpowered: no light, the output transistor is off and the pull-up holds C at 5 V', () => {
    expect(near(opto(false)['u:C'], 5, 0.001)).toBe(true);
  });
});

describe('level-shifter-4ch (4 x BSS138 + pull-ups)', () => {
  const ls = (lv1: number) => run(circuit([V('hv', 5), V('lv', 3.3), V('d', lv1), GND, { id: 'u', kind: 'level-shifter-4ch' }], [
    wire('1', ['hv', 'OUT'], ['u', 'HV']), wire('2', ['lv', 'OUT'], ['u', 'LV']), wire('3', ['d', 'OUT'], ['u', 'LV1']),
    wire('4', ['g', 'GND'], ['u', 'GND']), wire('5', ['g', 'GND'], ['u', 'GND2'])]), 5).tel.nodeVoltages;
  it('LV1 driven low pulls HV1 low, LV1 high (3.3 V) lets HV1 rise to the 5 V pull-up; an undriven channel idles at 5 V', () => {
    expect(ls(0)['u:HV1']).toBeLessThan(0.1);
    expect(near(ls(3.3)['u:HV1'], 5, 0.01)).toBe(true);
    expect(near(ls(0)['u:HV2'], 5, 0.01)).toBe(true);
  });
});

describe('breadboard-half power rails', () => {
  const bb = (a: string, b: string) => run(circuit([V('v', 5), GND, R('r', 1000), { id: 'b', kind: 'breadboard-half' }], [
    wire('1', ['v', 'OUT'], ['b', a]), wire('2', ['b', b], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 3).tel.nodeVoltages;
  it('top and bottom rails are separate strips (the Jameco BB400 sheet has four rails); a wire to the same rail pin carries through', () => {
    expect(bb('TOP_PLUS', 'BOT_PLUS')['r:A']).toBeLessThan(0.1);
    expect(near(bb('TOP_PLUS', 'TOP_PLUS')['r:A'], 5, 0.001)).toBe(true);
  });
  it('a + rail is not joined to a row pin, and two row pins are separate points (no row strips are modelled)', () => {
    expect(bb('TOP_PLUS', 'ROW_1')['r:A']).toBeLessThan(0.1);
    expect(bb('ROW_1', 'ROW_5')['r:A']).toBeLessThan(0.1);
  });
});

describe('bjt-2n3906 (PNP)', () => {
  const pnp = (baseV: number) => run(circuit([V('v', 5), V('b', baseV), GND, R('rb', 10e3), R('rc', 1000), { id: 'q', kind: 'bjt-2n3906' }], [
    wire('1', ['v', 'OUT'], ['q', 'E']), wire('2', ['b', 'OUT'], ['rb', 'A']), wire('3', ['rb', 'B'], ['q', 'B']), wire('4', ['q', 'C'], ['rc', 'A']), wire('5', ['rc', 'B'], ['g', 'GND'])]), 5).tel.nodeVoltages;
  it('base pulled to ground through 10k turns the PNP on (collector within 0.5 V of the 5 V emitter); base at the emitter voltage turns it off', () => {
    expect(pnp(0)['q:C']).toBeGreaterThan(4.4);
    expect(pnp(5)['q:C']).toBeLessThan(0.1);
  });
});

describe('partCoverage: parts proven electrical above (and the probes that read the solved voltages) are not listed as visual or bus models', () => {
  it.each(['optocoupler-pc817', 'level-shifter-4ch', 'breadboard-half', 'bjt-2n3906', 'mosfet-irf9540', 'relay-1ch', 'relay-2ch', 'ntc-3950', 'voltage-probe', 'multimeter-node', 'oscilloscope-probe'])('%s is electrical', (kind) => {
    const c = COMPONENT_CATALOG.find((p) => p.kind === kind)!;
    expect(partCoverage(c as never).level).toBe('electrical');
  });
  it.each(['rotary-encoder', 'seven-seg-1digit', 'seven-seg-tm1637', 'keypad-4x4'])('%s stays classified visual (sketch probes found no effect on the pins: a pressed encoder and a set keypad key read as idle pull-ups)', (kind) => {
    const c = COMPONENT_CATALOG.find((p) => p.kind === kind)!;
    expect(partCoverage(c as never).level).toBe('visual');
  });
});
