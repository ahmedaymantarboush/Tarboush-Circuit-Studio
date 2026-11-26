// Powered-sensor rule and the missing sensor outputs (rain, sound, ACS712, TCRT5000, open-collector Hall).
// A sensor drives its output only when VCC-GND is inside the supply range of its sheet; otherwise its output pins float.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const volts = (kind: string, props: Record<string, unknown>, vcc: number | null, opts: { pull?: [string, number, number] } = {}) => {
  const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 's', kind, props }];
  const ws = [wire('1', ['s', 'GND'], ['g', 'GND'])];
  if (vcc !== null) { comps.push({ id: 'v', kind: 'power-5v', props: { voltage: vcc } }); ws.push(wire('2', ['v', 'OUT'], ['s', 'VCC'])); }
  if (opts.pull) { // [pin, ohm, rail volts]: resistor from the rail to the pin
    comps.push({ id: 'vp', kind: 'power-5v', props: { voltage: opts.pull[2] } }, { id: 'rp', kind: 'resistor', props: { resistance: opts.pull[1] } });
    ws.push(wire('3', ['vp', 'OUT'], ['rp', 'A']), wire('4', ['rp', 'B'], ['s', opts.pull[0]]));
  }
  const t: any = run(circuit(comps as never, ws), 5).tel;
  return { v: t.nodeVoltages as Record<string, number>, faults: (t.faults ?? []).map((f: any) => f.id) as string[] };
};
const near = (a: number, b: number, tol = 0.005) => Math.abs(a - b) < tol;

describe('unpowered rule: output only inside the sheet supply range', () => {
  const cases: Array<[string, Record<string, unknown>, string, number, number, number]> = [
    // kind, props, out pin, min V, max V, expected output when on
    ['pir-hcsr501', { motion: true }, 'OUT', 4.5, 20, 3.3],
    ['lm35', { temperatureC: 25 }, 'OUT', 4, 30, 0.25],
    ['tmp36', { temperatureC: 25 }, 'OUT', 2.7, 5.5, 0.75],
  ];
  for (const [kind, props, pin, lo, hi, on] of cases) {
    it(`${kind}: VCC unconnected gives no output`, () => { expect(volts(kind, props, null).v[`s:${pin}`]).toBeLessThan(0.05); });
    it(`${kind}: just under ${lo} V gives no output, at ${lo} V and at ${hi} V it drives ${on} V`, () => {
      expect(volts(kind, props, lo - 0.3).v[`s:${pin}`]).toBeLessThan(0.05);
      expect(near(volts(kind, props, lo).v[`s:${pin}`], on)).toBe(true);
      expect(near(volts(kind, props, hi).v[`s:${pin}`], on)).toBe(true);
    });
  }
  it('tmp36 above 5.5 V is out of range: no output at 7 V', () => { expect(volts('tmp36', { temperatureC: 25 }, 7).v['s:OUT']).toBeLessThan(0.05); });
  it('an unpowered sensor with VCC floating reports a warning naming it', () => {
    expect(volts('pir-hcsr501', { motion: true }, null).faults).toContain('sensor-unpowered-s');
    expect(volts('pir-hcsr501', { motion: true }, 5).faults).not.toContain('sensor-unpowered-s');
  });
});

describe('ACS712 (sheet: zero current 0.5 x VCC, 185 mV/A for the 5 A part, ratiometric, 4.5 to 5.5 V)', () => {
  for (const [a, v] of [[0, 2.5], [2, 2.87], [-2, 2.13], [5, 3.425], [-5, 1.575]] as const) {
    it(`${a} A at 5 V reads ${v} V within 5 mV`, () => { expect(near(volts('acs712', { currentAmps: a }, 5).v['s:OUT'], v)).toBe(true); });
  }
  it('ratiometric: at 4.5 V and 0 A it reads 2.25 V, at 5.5 V and 0 A 2.75 V', () => {
    expect(near(volts('acs712', { currentAmps: 0 }, 4.5).v['s:OUT'], 2.25)).toBe(true);
    expect(near(volts('acs712', { currentAmps: 0 }, 5.5).v['s:OUT'], 2.75)).toBe(true);
  });
  it('3 V is out of range: no output', () => { expect(volts('acs712', { currentAmps: 0 }, 3).v['s:OUT']).toBeLessThan(0.05); });
});

describe('A3144 Hall switch is open collector (sheet: VOUT(SAT) 175 mV at 20 mA, leakage under 1 uA)', () => {
  it('magnet present: OUT saturates low, 10 kohm pull-up to 5 V reads under 0.02 V', () => {
    expect(volts('hall-sensor', { magnetPresent: true }, 5, { pull: ['OUT', 10000, 5] }).v['s:OUT']).toBeLessThan(0.02);
  });
  it('no magnet: OUT floats up to the pull-up, 10 kohm to 5 V reads 5 V within 20 mV', () => {
    expect(near(volts('hall-sensor', { magnetPresent: false }, 5, { pull: ['OUT', 10000, 5] }).v['s:OUT'], 5, 0.02)).toBe(true);
  });
  it('no magnet with a 3.3 V pull-up reads 3.3 V (not forced to a fixed level)', () => {
    expect(near(volts('hall-sensor', { magnetPresent: false }, 5, { pull: ['OUT', 10000, 3.3] }).v['s:OUT'], 3.3, 0.02)).toBe(true);
  });
  it('powered below 4.5 V: the output does not switch (floats to the pull-up even with the magnet)', () => {
    expect(volts('hall-sensor', { magnetPresent: true }, 3, { pull: ['OUT', 10000, 5] }).v['s:OUT']).toBeGreaterThan(4.9);
  });
});

describe('rain, sound and TCRT5000 outputs (illustrative curves; DO polarity unverified)', () => {
  it('rain: AO = 3.3 V - 3.0 V x wetness; DO low at 50 percent and above', () => {
    expect(near(volts('rain-sensor', { wetnessPct: 0 }, 5).v['s:AO'], 3.3)).toBe(true);
    expect(near(volts('rain-sensor', { wetnessPct: 100 }, 5).v['s:AO'], 0.3)).toBe(true);
    expect(near(volts('rain-sensor', { wetnessPct: 49 }, 5).v['s:DO'], 3.3)).toBe(true);
    expect(near(volts('rain-sensor', { wetnessPct: 50 }, 5).v['s:DO'], 0)).toBe(true);
  });
  it('sound: AO = 0.2 V + 3.0 V x (dB - 20) / 90 (0.2 to 3.2 V); DO high at 80 dB and above', () => {
    expect(near(volts('sound-sensor', { soundDb: 20 }, 5).v['s:AO'], 0.2)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 65 }, 5).v['s:AO'], 1.7)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 110 }, 5).v['s:AO'], 3.2)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 79 }, 5).v['s:DO'], 0)).toBe(true);
    expect(near(volts('sound-sensor', { soundDb: 80 }, 5).v['s:DO'], 3.3)).toBe(true);
  });
  it('tcrt5000: over a black line AO 3.0 V and DO 3.3 V; over white AO 0.4 V and DO 0 V', () => {
    expect(near(volts('tcrt5000', { onBlackLine: true }, 5).v['s:AO'], 3.0)).toBe(true);
    expect(near(volts('tcrt5000', { onBlackLine: true }, 5).v['s:DO'], 3.3)).toBe(true);
    expect(near(volts('tcrt5000', { onBlackLine: false }, 5).v['s:AO'], 0.4)).toBe(true);
    expect(near(volts('tcrt5000', { onBlackLine: false }, 5).v['s:DO'], 0)).toBe(true);
  });
  it('each of the three has no output with VCC unconnected', () => {
    expect(volts('rain-sensor', { wetnessPct: 0 }, null).v['s:AO']).toBeLessThan(0.05);
    expect(volts('sound-sensor', { soundDb: 65 }, null).v['s:AO']).toBeLessThan(0.05);
    expect(volts('tcrt5000', { onBlackLine: true }, null).v['s:AO']).toBeLessThan(0.05);
  });
});
