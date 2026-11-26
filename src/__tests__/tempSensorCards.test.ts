// LM35 (TI SNIS159H) and TMP36 (Analog Devices TMP35/36/37 Rev H): ideal-behaviour cards. OUT is a fixed voltage from the `temperatureC` prop.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const GND = { id: 'g', kind: 'power-gnd' };

/** Sensor on 5 V, OUT optionally through `load` ohm to ground. Returns the OUT node voltage. */
const out = (kind: string, temperatureC: number, load = 0, vcc: number | null = 5) => {
  const comps: object[] = [GND, { id: 's', kind, props: { temperatureC } }];
  const ws = [wire('1', ['s', 'GND'], ['g', 'GND'])];
  if (vcc !== null) { comps.push({ id: 'v', kind: 'power-5v', props: { voltage: vcc } }); ws.push(wire('2', ['v', 'OUT'], ['s', 'VCC'])); }
  if (load > 0) { comps.push({ id: 'r', kind: 'resistor', props: { resistance: load } }); ws.push(wire('3', ['s', 'OUT'], ['r', 'A']), wire('4', ['r', 'B'], ['g', 'GND'])); }
  const t: any = run(circuit(comps as never, ws), 5).tel;
  return { v: t.nodeVoltages['s:OUT'] as number, faults: (t.faults ?? []).map((f: any) => f.id) as string[] };
};

describe('pins match the TO-92 pin table (pin 1 +VS, pin 2 VOUT, pin 3 GND on both sheets)', () => {
  for (const k of ['lm35', 'tmp36']) {
    it(`${k}: VCC, OUT, GND in that order down the left side`, () => {
      const p = [...part(k).pins].sort((a, b) => a.offset - b.offset);
      expect(p.map((x) => x.id)).toEqual(['VCC', 'OUT', 'GND']);
      expect(p.map((x) => x.label)).toEqual(['VS', 'VOUT', 'GND']);
    });
  }
});

describe('catalog specs and links', () => {
  it('lm35 carries the sheet scale, single-supply range and supply', () => {
    expect(part('lm35').specs).toMatchObject({ Scale: '10 mV/°C', Range: '2–150°C (single supply)', Supply: '4V–30V' });
    expect(part('lm35').datasheetUrl).toBe('https://www.ti.com/lit/ds/symlink/lm35.pdf');
  });
  it('tmp36 carries the sheet offset, scale and supply', () => {
    expect(part('tmp36').specs).toMatchObject({ Offset: '500 mV @ 0°C', Scale: '10 mV/°C', Supply: '2.7V–5.5V' });
  });
});

describe('LM35: 10.0 mV/degC from 0 mV (sheet: VOUT 250 mV at 25 C, 1500 mV at 150 C)', () => {
  for (const [c, mv] of [[2, 20], [25, 250], [50, 500], [100, 1000], [150, 1500]] as const) {
    it(`${c} C reads ${mv} mV within 2 mV`, () => { expect(Math.abs(out('lm35', c).v * 1000 - mv)).toBeLessThan(2); });
  }
  it('single supply: below 0 C the output stays at 0 V (the sheet reaches -550 mV at -55 C only with a negative supply)', () => {
    expect(Math.abs(out('lm35', -20).v)).toBeLessThan(0.002);
  });
  it('the output holds with a 10 kohm load (sheet output impedance 0.1 ohm at 1 mA)', () => {
    expect(Math.abs(out('lm35', 25, 10000).v - 0.25)).toBeLessThan(0.002);
  });
  it('no fault raised', () => { expect(out('lm35', 25).faults).toEqual([]); });
});

describe('TMP36: 500 mV offset plus 10 mV/degC (sheet table 4: 0.5 V offset, 750 mV at 25 C, output range 100 to 2000 mV)', () => {
  for (const [c, mv] of [[-40, 100], [0, 500], [25, 750], [100, 1500], [125, 1750]] as const) {
    it(`${c} C reads ${mv} mV within 2 mV`, () => { expect(Math.abs(out('tmp36', c).v * 1000 - mv)).toBeLessThan(2); });
  }
  it('the output is capped at the 2000 mV top of the sheet output range', () => {
    expect(out('tmp36', 200).v).toBeLessThanOrEqual(2.002);
  });
  it('no fault raised', () => { expect(out('tmp36', 25).faults).toEqual([]); });
});

describe('known gaps pinned (a fix turns these red: flip to it)', () => {
  it.fails('an unpowered LM35 (VS floating) should not drive its output', () => { expect(out('lm35', 25, 0, null).v).toBeLessThan(0.05); });
  it.fails('an unpowered TMP36 (VS floating) should not drive its output', () => { expect(out('tmp36', 25, 0, null).v).toBeLessThan(0.05); });
});
