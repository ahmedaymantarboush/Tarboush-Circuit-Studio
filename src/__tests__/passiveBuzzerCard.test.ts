// buzzer-passive (Murata PKM13EPYH4000-A0 piezo sounder, spec JGB40-1586A, 2017-12-26): capacitance 5.5 nF +-30 % at 1 kHz, max input +-15 V o-p, SPL 70 dB min at 0.1 m (+-1.5 V o-p, 4 kHz square), 12.6 mm.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'buzzer-passive')!;
/** volts through rSeries into the piezo to GND; runs `steps` frames of dt seconds. */
const drive = (volts: number, rSeries: number, steps: number, dt: number) => {
  const { tel } = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: volts } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: rSeries } }, { id: 'b', kind: 'buzzer-passive' }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', '+']), wire('3', ['b', '-'], ['g', 'GND'])]), steps, dt);
  return { v: tel.nodeVoltages['b:+'], tel, faults: tel.faults.filter((f) => f.id.includes('buzzer')) };
};
describe('passive piezo PKM13EPYH4000-A0 is a capacitor', () => {
  it('there is no DC path: 5 V through 1 kohm settles at the full 5 V across the piezo (the old 180 ohm model read 0.76 V)', () => {
    const x = drive(5, 1000, 5, 0.01);
    expect(x.v).toBeGreaterThan(4.95);
  });
  it('it charges with the sheet capacitance 5.5 nF: through 1 Mohm, after 5 ms the voltage is 5 x (1 - exp(-5 ms / 5.5 ms)) = 2.99 V within 0.2 V', () => {
    const x = drive(5, 1e6, 5, 0.001);
    expect(x.v).toBeGreaterThan(2.8);
    expect(x.v).toBeLessThan(3.2);
  });
  it('a single coarse 5 ms frame through 1 Mohm (dt close to tau 5.5 ms) still lands on the exact 2.98 V, not the 2.38 V of one backward-Euler step: the piezo takes the reactive-element time stepping', () => {
    const x = drive(5, 1e6, 1, 0.005);
    expect(x.v).toBeGreaterThan(2.9);
    expect(x.v).toBeLessThan(3.06);
  });
  it('a piezo with only one pin wired is a floating subcircuit (DC-open like a capacitor), and says so', () => {
    const { tel } = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'buzzer-passive' }], [wire('1', ['v', 'OUT'], ['b', '+'])]), 5, 0.01);
    expect(tel.faults.some((f) => f.id === 'floating-subnet')).toBe(true);
  });
  it('a diode charging the piezo (1 Mohm bleed, 1 ms frames) never rings above the 5 V source: the stiff diode cut-off is caught for the piezo like for a capacitor', () => {
    const { trace } = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'd', kind: 'diode-1n4007' }, { id: 'b', kind: 'buzzer-passive' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e6 } }], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['b', '+']), wire('3', ['b', '-'], ['g', 'GND']), wire('4', ['d', 'K'], ['rl', 'A']), wire('5', ['rl', 'B'], ['g', 'GND'])]), 100, 0.001);
    expect(Math.max(...trace.map((t) => t['nodeVoltages']['b:+']))).toBeLessThanOrEqual(5.0);
  });
  it('the steady DC draw is not a flat 12 mA: with 5 V settled, the total supply current is under 1 mA', () => {
    expect(drive(5, 1000, 5, 0.01).tel.totalCurrentMa).toBeLessThan(1);
  });
  it('a piezo wired between a series resistor and ground, both pins connected, is not flagged as a short or a floating subcircuit', () => {
    const x = drive(5, 1000, 3, 0.01);
    expect(x.tel.faults.filter((f) => /float|short/i.test(f.title + f.id))).toHaveLength(0);
  });
  it('above the sheet maximum input of 15 V o-p a warning names 15 V; 14 V gives none', () => {
    const hi = drive(16, 1000, 3, 0.01);
    expect(hi.faults).toHaveLength(1);
    expect(hi.faults[0].id).toBe('buzzer-over-voltage-b');
    expect(hi.faults[0].detail).toContain('15 V');
    expect(drive(14, 1000, 3, 0.01).faults).toHaveLength(0);
  });
});
describe('passive piezo catalog', () => {
  it('specs and link: PKM13EPYH4000-A0, 5.5 nF +-30 % at 1 kHz, 15 V o-p max, 70 dB min; no 85 dB or 20 Hz to 10 kHz', () => {
    expect(part.partNumber).toBe('PKM13EPYH4000-A0');
    expect(part.datasheetUrl).toBe('https://doc.platan.ru/pdf/datasheets/murata/SPEC-PKM13EPYH4000-A0.pdf_1517839212000.pdf');
    const s = JSON.stringify(part.specs);
    for (const t of ['5.5 nF', '30 %', '15 V', '70 dB']) expect(s).toContain(t);
    expect(s).not.toContain('85 dB');
    expect(s).not.toContain('20Hz');
    expect(part.defaultProps.capacitanceNf).toBe(5.5);
    expect(part.defaultProps.maxInputV).toBe(15);
    expect(part.name).toContain('PKM13EPYH4000-A0');
  });
});
