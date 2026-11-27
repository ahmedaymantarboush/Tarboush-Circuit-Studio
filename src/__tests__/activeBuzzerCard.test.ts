// buzzer-active (5 V active buzzer, net4web 0711906114370 sheet 2023/05/19): optimum 5 V, operating about 3 to 7 V, max 30 mA, resonance 2300 Hz +-500, 79 dB at 5 V, more than 85 dB at 7 V.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'buzzer-active')!;
const at = (volts: number, kind = 'buzzer-active') => {
  const { tel } = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: volts } }, { id: 'g', kind: 'power-gnd' }, { id: 'b', kind }], [wire('1', ['v', 'OUT'], ['b', '+']), wire('2', ['b', '-'], ['g', 'GND'])]));
  const st = (tel.componentStates as any).b;
  return { st, tel, faults: tel.faults.filter((f) => f.id.includes('buzzer')) };
};
describe('active buzzer 5 V', () => {
  it('at 5 V it sounds, draws about 27.8 mA (180 ohm assumption, under the 30 mA max) and that current is in the total, not a flat 12 mA', () => {
    const x = at(5);
    expect(x.st.active).toBe(true);
    expect(x.st.currentMa).toBeGreaterThan(27);
    expect(x.st.currentMa).toBeLessThan(28.5);
    expect(x.tel.totalCurrentMa).toBeGreaterThan(27);
    expect(x.tel.totalCurrentMa).toBeLessThan(29);
  });
  it('the operating range starts at about 3 V: 2.9 V is silent, 3.1 V sounds', () => {
    expect(at(2.9).st.active).toBe(false);
    expect(at(3.1).st.active).toBe(true);
  });
  it('below 3 V it is silent but the 180 ohm load still draws: 2.9 V reports about 16 mA in the total', () => {
    const x = at(2.9);
    expect(x.tel.totalCurrentMa).toBeGreaterThan(15.5);
    expect(x.tel.totalCurrentMa).toBeLessThan(16.7);
  });
  it('the stamped load is 180 ohm: 5 V through 180 ohm puts 2.5 V across the buzzer', () => {
    const { tel } = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 180 } }, { id: 'b', kind: 'buzzer-active' }], [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', '+']), wire('3', ['b', '-'], ['g', 'GND'])]));
    expect(tel.nodeVoltages['b:+']).toBeGreaterThan(2.45);
    expect(tel.nodeVoltages['b:+']).toBeLessThan(2.55);
  });
  it('above the 7 V upper operating voltage a warning names 7 V; at 5 V and 7 V there is none', () => {
    const x = at(8);
    expect(x.faults).toHaveLength(1);
    expect(x.faults[0].id).toBe('buzzer-over-voltage-b');
    expect(x.faults[0].detail).toContain('7 V');
    expect(at(5).faults).toHaveLength(0);
    expect(at(6.9).faults).toHaveLength(0);
  });
  it('the passive piezo does not read active at a steady 2 V (it sounds only from an alternating drive, see passiveBuzzerAlternating.test.ts)', () => {
    expect(at(2, 'buzzer-passive').st.active).toBe(false);
  });
});
describe('active buzzer catalog', () => {
  it('specs and link: net4web 5 V buzzer sheet, 2300 Hz +-500, 3 to 7 V, 30 mA max, 79 dB at 5 V; no 2400 Hz or 3.3 V', () => {
    expect(part.datasheetUrl).toBe('https://www.net4web.de/downloads/datasheets/datasheet_active_buzzer_5v_english_190523.pdf');
    const s = JSON.stringify(part.specs);
    for (const t of ['2300', '500 Hz', '3 to 7 V', '30 mA', '79 dB']) expect(s).toContain(t);
    expect(s).not.toContain('2400');
    expect(s).not.toContain('3.3');
    expect(part.description).not.toContain('2.4kHz');
    expect(part.defaultProps.minVoltage).toBe(3);
    expect(part.defaultProps.maxVoltage).toBe(7);
    expect(part.defaultProps.loadOhm).toBe(180);
  });
});
