// A power MOSFET has a body diode (anode on the source for an N channel). With the drain and source swapped and the gate off the part
// still conducts through it. The diode here is a generic silicon junction (0.7 V at 5 mA), NOT the IRLZ44N datasheet Vsd.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const sw = (kind: string, swap: boolean, vgate: number) => run(circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'vg', kind: 'power-5v', props: { voltage: vgate } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 100 } }, { id: 'q', kind }],
  [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['q', swap ? 'S' : 'D']), wire('3', ['q', swap ? 'D' : 'S'], ['g', 'GND']), wire('4', ['vg', 'OUT'], ['q', 'G']),
    wire('5', ['v', 'GND'], ['g', 'GND']), wire('6', ['vg', 'GND'], ['g', 'GND'])]), 3).tel;

describe('MOSFET body diode', () => {
  it('N channel wired correctly, gate off: blocks (load node stays at 5 V)', () => {
    expect(sw('mosfet-irlz44n', false, 0).nodeVoltages['rl:B']).toBeGreaterThan(4.99);
  });
  it('N channel with drain and source swapped, gate off: the body diode conducts, load node about one diode drop (0.6 to 1.0 V), not 5 V', () => {
    const v = sw('mosfet-irlz44n', true, 0).nodeVoltages['rl:B'];
    expect(v).toBeGreaterThan(0.6);
    expect(v).toBeLessThan(1.0);
  });
  it('N channel swapped with the gate on still conducts through the channel (about 0 V)', () => {
    expect(sw('mosfet-irlz44n', true, 5).nodeVoltages['rl:B']).toBeLessThan(0.1);
  });
  it('P channel (irf9540) wired backwards, gate off: drain on 12 V feeds the load through the body diode (anode on the drain), about 11 to 11.5 V on a 1k load', () => {
    const tl = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 12 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'mosfet-irf9540' }],
      [wire('1', ['v', 'OUT'], ['q', 'D']), wire('2', ['q', 'S'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'G'], ['v', 'OUT']), wire('5', ['v', 'GND'], ['g', 'GND'])]), 3).tel;
    expect(tl.nodeVoltages['rl:A']).toBeGreaterThan(11);
    expect(tl.nodeVoltages['rl:A']).toBeLessThan(11.5);
  });
});
