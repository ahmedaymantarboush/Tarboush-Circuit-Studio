// diode-schottky-1n5819 (Vishay 1N5819): VF max 0.60 V at 1 A and 0.90 V at 3.1 A (pulse, 25 C), IF(AV) 1 A, VRRM 40 V, IFSM 25 A, CJ 110 pF (Vishay 88525, 1N5817 to 1N5819).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'diode-schottky-1n5819')!;
/** 5 V through r into the anode, cathode to GND; returns the anode voltage and the current in A. */
const forward = (r: number) => {
  const v = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: r } }, { id: 'd', kind: 'diode-schottky-1n5819' }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])])).tel.nodeVoltages['d:A'];
  return { v, a: (5 - v) / r };
};
describe('schottky 1N5819 forward drop', () => {
  it('at about 1 A the drop is the sheet maximum VF 0.60 V within 0.03 V', () => {
    const x = forward(4.4);
    expect(x.a).toBeGreaterThan(0.95);
    expect(x.a).toBeLessThan(1.05);
    expect(x.v).toBeGreaterThan(0.57);
    expect(x.v).toBeLessThan(0.63);
  });
  it('at about 3.1 A the drop stays at or below the sheet maximum VF 0.90 V', () => {
    const x = forward(1.4);
    expect(x.a).toBeGreaterThan(2.9);
    expect(x.v).toBeLessThan(0.9);
  });
  it('at 10 mA it is a low Schottky drop, below the 0.60 V maximum and above 0.3 V', () => {
    const x = forward(440);
    expect(x.v).toBeLessThan(0.6);
    expect(x.v).toBeGreaterThan(0.3);
  });
});
describe('schottky catalog', () => {
  it('specs: VF 0.60 V max at 1 A (not 0.35 V), IF(AV) 1 A, VRRM 40 V, IFSM 25 A; link is the Vishay 88525 sheet', () => {
    expect(part.datasheetUrl).toBe('https://www.vishay.com/docs/88525/1n5817.pdf');
    expect(part.defaultProps.forwardVoltage).toBe(0.6);
    expect(part.defaultProps.vfCurrentMa).toBe(1000);
    const s = JSON.stringify(part.specs);
    expect(s).toContain('0.60 V');
    expect(s).not.toContain('0.35');
    expect(s).toContain('max VF');
    expect(s).toContain('reads high at light load');
    expect(s).toContain('40 V');
    expect(s).toContain('25 A');
  });
});
