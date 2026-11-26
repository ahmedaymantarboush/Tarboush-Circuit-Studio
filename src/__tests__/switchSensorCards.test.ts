// A3144 Hall switch, FC-51 style IR obstacle module, TCRT5000 and ACS712: `ideal` cards (levels chosen by props).
// Sheets opened: Allegro A3141-4, Allegro ACS712, Vishay 83760 (TCRT5000), components101 IR sensor module page.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const nodes = (kind: string, props: Record<string, unknown>, extra: Array<[string, number]> = []) => {
  const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind, props }];
  const ws = [wire('1', ['s', 'GND'], ['g', 'GND']), wire('2', ['v', 'OUT'], ['s', 'VCC'])];
  extra.forEach(([pin, ohm], i) => { comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: ohm } }); ws.push(wire(`a${i}`, ['s', pin], [`r${i}`, 'A']), wire(`b${i}`, [`r${i}`, 'B'], ['g', 'GND'])); });
  const t: any = run(circuit(comps as never, ws), 5).tel;
  return t.nodeVoltages as Record<string, number>;
};

describe('pins and specs', () => {
  it('A3144 pins VCC, GND, OUT in the order of the sheet (pin 1 VCC, 2 GND, 3 OUT); specs carry 4.5-24 V and BOP 70-350 G', () => {
    expect([...part('hall-sensor').pins].sort((a, b) => a.offset - b.offset).map((p) => p.id)).toEqual(['VCC', 'GND', 'OUT']);
    expect(part('hall-sensor').specs).toMatchObject({ Output: 'Open Collector', Supply: '4.5V–24V', Operate: '70–350 G (A3144)' });
  });
  it('ir-obstacle specs: up to 20 cm, 5 V (page opened); no unsupported 38 kHz claim', () => {
    expect(part('ir-obstacle').specs).toMatchObject({ Range: 'up to 20 cm, adjustable', Supply: '5V' });
    expect(part('ir-obstacle').description).not.toMatch(/38\s*kHz/i);
  });
  it('tcrt5000 and acs712 specs carry the sheet values', () => {
    expect(part('tcrt5000').specs).toMatchObject({ Ic: '1 mA typ at IF 10 mA, 12 mm' });
    expect(part('acs712').specs).toMatchObject({ Sensitivity: '185 mV/A', Range: '±5A', Supply: '4.5V–5.5V', Zero: 'VCC/2' });
  });
  it('acs712 pin ids VCC, OUT, GND (module pin order is not on the sheet, which is the SOIC chip: unverified)', () => {
    expect(part('acs712').pins.map((p) => p.id).sort()).toEqual(['GND', 'OUT', 'VCC']);
  });
});

describe('Hall switch OUT (solver: 0 V with the magnet, 3.3 V without)', () => {
  it('magnet present pulls OUT to 0 V (sheet: VOUT(SAT) 175 mV typ, 400 mV max at 20 mA)', () => {
    expect(Math.abs(nodes('hall-sensor', { magnetPresent: true })['s:OUT'])).toBeLessThan(0.005);
  });
  it('no magnet reads 3.3 V (ideal source; the real output is open collector and floats without a pull-up: gap pinned below)', () => {
    expect(Math.abs(nodes('hall-sensor', { magnetPresent: false })['s:OUT'] - 3.3)).toBeLessThan(0.005);
  });
});

describe('IR obstacle OUT (solver: active low, 0 V with an obstacle, 3.3 V without; polarity UNVERIFIED)', () => {
  it('obstacle reads 0 V and no obstacle 3.3 V', () => {
    expect(Math.abs(nodes('ir-obstacle', { obstacle: true })['s:OUT'])).toBeLessThan(0.005);
    expect(Math.abs(nodes('ir-obstacle', { obstacle: false })['s:OUT'] - 3.3)).toBeLessThan(0.005);
  });
});

describe('known gaps pinned (a fix turns these red: flip to it)', () => {
  it.fails('Hall switch without a magnet should float (open collector), not drive 3.3 V: with a 10 kohm load to ground it should read about 0 V', () => {
    expect(nodes('hall-sensor', { magnetPresent: false }, [['OUT', 10000]])['s:OUT']).toBeLessThan(0.1);
  });
  it.fails('ACS712 has no output: at 0 A it should read VCC/2 = 2.5 V', () => {
    expect(Math.abs(nodes('acs712', { currentAmps: 0 })['s:OUT'] - 2.5)).toBeLessThan(0.05);
  });
  it.fails('ACS712 at +2 A should read 2.5 V + 2 x 0.185 V = 2.87 V (sheet 185 mV/A)', () => {
    expect(Math.abs(nodes('acs712', { currentAmps: 2 })['s:OUT'] - 2.87)).toBeLessThan(0.02);
  });
  it.fails('TCRT5000 has no output: over a black line AO should be higher than over a white surface', () => {
    const black = nodes('tcrt5000', { onBlackLine: true })['s:AO'];
    const white = nodes('tcrt5000', { onBlackLine: false })['s:AO'];
    expect(Math.abs(black - white)).toBeGreaterThan(0.5);
  });
});
