// thermistor-ntc (Vishay NTCLE100E3103*B0): R25 10 kohm, B25/85 3977 K +-0.75 %, -40 to +125 C, 500 mW at 55 C (Vishay 29049, rev 07-May-2025, table on page 10).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { ntcBetaResistance, resolveParam } from '../simulation/models/registry';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'thermistor-ntc')!;
/** 5 V into the NTC, 10 k to GND; the midpoint gives the NTC resistance. */
const rOf = (temperatureC: number) => {
  const v = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 't', kind: 'thermistor-ntc', props: { temperatureC } }, { id: 'r', kind: 'resistor', props: { resistance: 10000 } }], [
    wire('1', ['v', 'OUT'], ['t', '1']), wire('2', ['t', '2'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])])).tel.nodeVoltages['r:A'];
  return (10000 * (5 - v)) / v;
};
const near = (x: number, ref: number, pct: number) => expect(Math.abs(x - ref) / ref).toBeLessThan(pct / 100);
describe('thermistor-ntc against the Vishay R/T table (10k column)', () => {
  it('25 C is R25 10000 ohm', () => near(rOf(25), 10000, 0.5));
  it('85 C reads 1070 ohm within 1 percent (table 1070)', () => near(rOf(85), 1070, 1));
  it('100 C reads 677.3 ohm within 2 percent (table 677.3)', () => near(rOf(100), 677.3, 2));
  it('0 C reads 32554 ohm within 5 percent (table 32 554)', () => near(rOf(0), 32554, 5));
  it('125 C, the top of the slider, reads 338.7 ohm within 5 percent (table 338.7; the model is 3.6 percent high)', () => near(rOf(125), 338.7, 5));
  it('50 C reads 3605 ohm within 2 percent (table 3605)', () => near(rOf(50), 3605, 2));
});
describe('thermistor-ntc kernel and catalog', () => {
  it('the ntc-beta kernel source and the solver share one formula; the default beta is 3950 only for the ntc-3950 part', () => {
    expect(resolveParam({ eq: 'ntc-beta' }, { temperatureC: 85, r25: 10000, beta: 3977 }, 0)).toBeCloseTo(ntcBetaResistance(85, 10000, 3977), 6);
    expect(resolveParam({ eq: 'ntc-beta' }, { temperatureC: 85 }, 0)).toBeCloseTo(ntcBetaResistance(85, 10000, 3950), 6);
  });
  it('catalog: NTCLE100E3103 with B 3977 K (not the MF52 3950), range -40 to 125 C, link is the Vishay 29049 sheet, slider spans the sheet range', () => {
    expect(part.partNumber).toBe('NTCLE100E3103');
    expect(part.datasheetUrl).toBe('https://www.vishay.com/docs/29049/ntcle100.pdf');
    expect(part.defaultProps.beta).toBe(3977);
    expect(part.defaultProps.r25).toBe(10000);
    const s = JSON.stringify(part.specs);
    expect(s).toContain('3977 K');
    expect(s).toContain('500 mW');
    const sl = part.interactiveControls?.find((c) => c.key === 'temperatureC');
    expect(sl?.min).toBe(-40);
    expect(sl?.max).toBe(125);
    expect(part.description).not.toMatch(/Steinhart/i);
  });
});
