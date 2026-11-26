// MQ-2, MQ-135 and the capacitive soil moisture module: `ideal` cards. The solver curves are illustrative (no transfer curve is on the sheets):
// soil AOUT = 3.0 V - 1.8 V x moisture; MQ AO = 0.4 V + 4.0 V x ppm / 2000 (cap 4.8 V), DO 3.3 V above 500 ppm.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const read = (kind: string, props: Record<string, unknown>, pin: string) => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind, props }];
  const ws = [wire('1', ['s', 'GND'], ['g', 'GND']), wire('2', ['v', 'OUT'], ['s', 'VCC'])];
  const t: any = run(circuit(comps as never, ws), 5).tel;
  return t.nodeVoltages[`s:${pin}`] as number;
};

describe('pins and specs', () => {
  it('the three parts carry VCC and GND; pin order on the board is not on any opened sheet (unverified)', () => {
    for (const k of ['mq2-gas', 'mq135-air', 'soil-moisture']) {
      const ids = part(k).pins.map((p) => p.id);
      expect(ids).toContain('VCC'); expect(ids).toContain('GND');
    }
    expect(part('soil-moisture').pins.map((p) => p.id).sort()).toEqual(['AOUT', 'GND', 'VCC']);
    expect(part('mq2-gas').pins.map((p) => p.id).sort()).toEqual(['AO', 'DO', 'GND', 'VCC']);
    expect(part('mq135-air').pins.map((p) => p.id).sort()).toEqual(['AO', 'DO', 'GND', 'VCC']);
  });
  it('specs carry the sheet values: soil 0-3.0 V and 3.3-5.5 V, MQ-2 300-10000 ppm and 5 V / 31 ohm heater, MQ-135 5 V / 33 ohm heater', () => {
    expect(part('soil-moisture').specs).toMatchObject({ Supply: '3.3V–5.5V' });
    expect(part('soil-moisture').specs.Output).toContain('0–3.0V (sheet)');
    expect(part('mq2-gas').specs).toMatchObject({ Range: '300–10000 ppm (sheet)', Heater: '5V, 31 ohm' });
    expect(part('mq135-air').specs).toMatchObject({ Heater: '5V, 33 ohm' });
    expect(part('mq135-air').specs.Target).not.toMatch(/^CO2/);
  });
});

describe('soil moisture AOUT (illustrative curve inside the sheet 0 to 3.0 V output range)', () => {
  for (const [pct, v] of [[0, 3.0], [45, 2.19], [100, 1.2]] as const) {
    it(`${pct} percent reads ${v} V within 5 mV`, () => { expect(Math.abs(read('soil-moisture', { moisturePct: pct }, 'AOUT') - v)).toBeLessThan(0.005); });
  }
  it('stays inside 0 to 3.0 V for every percent', () => {
    for (let pct = 0; pct <= 100; pct += 10) { const v = read('soil-moisture', { moisturePct: pct }, 'AOUT'); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(3.005); }
  });
  it('drier soil reads a higher voltage (capacitive sensor falls when wet)', () => {
    expect(read('soil-moisture', { moisturePct: 10 }, 'AOUT')).toBeGreaterThan(read('soil-moisture', { moisturePct: 80 }, 'AOUT'));
  });
});

for (const kind of ['mq2-gas', 'mq135-air']) {
  describe(`${kind} AO and DO (illustrative curve, no sheet transfer curve)`, () => {
    for (const [ppm, v] of [[10, 0.42], [500, 1.4], [2000, 4.4], [2500, 4.8]] as const) {
      it(`${ppm} ppm reads AO ${v} V within 5 mV (cap 4.8 V)`, () => { expect(Math.abs(read(kind, { ppm }, 'AO') - v)).toBeLessThan(0.005); });
    }
    it('DO is 0 V at 500 ppm and 3.3 V just above it', () => {
      expect(Math.abs(read(kind, { ppm: 500 }, 'DO'))).toBeLessThan(0.005);
      expect(Math.abs(read(kind, { ppm: 510 }, 'DO') - 3.3)).toBeLessThan(0.005);
    });
  });
}
