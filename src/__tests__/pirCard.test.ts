// HC-SR501 PIR module, ideal-behaviour card: OUT is a fixed 3.3 V / 0 V level chosen by the `motion` prop.
// Sources opened: Tayda A-4432 sheet (supply, 3.3 V output, delay, block time, trigger jumper) and the Particle-hosted maker sheet (4.5-20 V, <50 uA, 3.3 V/0 V).
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'pir-hcsr501')!;
const GND = { id: 'g', kind: 'power-gnd' };
const V = (v: number) => ({ id: 'v', kind: 'power-5v', props: { voltage: v } });

/** PIR powered from `vcc` volts (null = VCC unconnected), OUT through `load` ohm to ground (0 = no load). */
const pir = (motion: boolean, vcc: number | null = 5, load = 0) => {
  const comps: object[] = [GND, { id: 'p', kind: 'pir-hcsr501', props: { motion } }];
  const ws = [wire('1', ['p', 'GND'], ['g', 'GND'])];
  if (vcc !== null) { comps.push(V(vcc)); ws.push(wire('2', ['v', 'OUT'], ['p', 'VCC'])); }
  if (load > 0) { comps.push({ id: 'r', kind: 'resistor', props: { resistance: load } }); ws.push(wire('3', ['p', 'OUT'], ['r', 'A']), wire('4', ['r', 'B'], ['g', 'GND'])); }
  const t: any = run(circuit(comps as never, ws), 5).tel;
  return { out: t.nodeVoltages['p:OUT'] as number, t };
};

describe('HC-SR501 catalog part', () => {
  it('has three pins VCC, OUT, GND (pin order on the board is not on the sheet text: unverified)', () => {
    expect(part.pins.map((p) => p.id).sort()).toEqual(['GND', 'OUT', 'VCC']);
  });
  it('specs carry the sheet range and supply', () => {
    expect(part.specs).toMatchObject({ Range: '7 meters', Supply: '4.5V–20V' });
  });
  it('datasheet link is the opened Tayda sheet, not the dead mpja.com link', () => {
    expect(part.datasheetUrl).toBe('https://www.taydaelectronics.com/datasheets/files/A-4432.pdf');
  });
});

describe('OUT level (sheet: high 3.3 V, low 0 V)', () => {
  it('motion on: 3.3 V within 5 mV, whatever the 5 V or 12 V supply', () => {
    for (const vcc of [5, 12]) expect(Math.abs(pir(true, vcc).out - 3.3)).toBeLessThan(0.005);
  });
  it('motion off: 0 V within 5 mV', () => {
    expect(Math.abs(pir(false).out)).toBeLessThan(0.005);
  });
  it('is an ideal source: a 1 kohm load still reads 3.3 V (3.3 mA)', () => {
    expect(Math.abs(pir(true, 5, 1000).out - 3.3)).toBeLessThan(0.005);
  });
  it('no fault is raised for the part', () => {
    expect((pir(true).t.faults ?? []).map((f: any) => f.id)).toEqual([]);
  });
});

describe('former gaps, now fixed (sensor supply rule and missing outputs)', () => {
  it('an unpowered module (VCC floating) does not drive OUT high', () => {
    expect(pir(true, null).out).toBeLessThan(0.1);
  });
});
