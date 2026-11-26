// capacitor-electrolytic: an ideal capacitor (i = C dv/dt) plus a reverse-polarity warning when the + (A) pin is more than 0.5 V below the - (K) pin.
// Catalog specs follow the Nichicon UVR series sheet (CAT.8100M): 1 to 22000 uF, +/-20 percent at 120 Hz, tan delta (not ESR).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'capacitor-electrolytic')!;
const spec = part.specs as Record<string, string>;
/** source of `volts` across a 1 kohm resistor into the cap; reversed puts the source on the K pin, so A sits below K. */
const faultIds = (volts: number, reversed: boolean, props: Record<string, unknown> = {}) => {
  const A = reversed ? 'B' : 'A';
  const B = reversed ? 'A' : 'B';
  const { tel } = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: volts } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'c', kind: 'capacitor-electrolytic', props }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', A]), wire('3', ['c', B], ['g', 'GND'])]), 100);
  return ((tel as any).faults ?? []).map((f: any) => f.id as string).filter((i: string) => i.startsWith('rev-cap'));
};

describe('capacitor-electrolytic reverse polarity warning', () => {
  it('5 V forward: no warning', () => { expect(faultIds(5, false)).toEqual([]); });
  it('5 V reversed: warning', () => { expect(faultIds(5, true)).toEqual(['rev-cap-c']); });
  it('0.7 V reversed raises the warning, 0.4 V reversed does not (the 0.5 V threshold is an engine choice, not a sheet value)', () => {
    expect(faultIds(0.7, true)).toEqual(['rev-cap-c']);
    expect(faultIds(0.4, true)).toEqual([]);
  });
  it('the part defaults to polarized: an explicit polarized false turns the warning off', () => { expect(faultIds(5, true, { polarized: false })).toEqual([]); });
});
describe('catalog specs follow the Nichicon UVR sheet', () => {
  it('range, tolerance and loss tangent are the sheet values and the unsourced ESR figure is gone', () => {
    expect(spec.Capacitance).toBe('1 to 22000 µF (UVR series)');
    expect(spec.Tolerance).toBe('±20 % at 120 Hz, 20 °C');
    expect(spec['tan δ']).toBe('0.08 to 0.28 max at 120 Hz (6.3 to 100 V ratings)');
    expect(spec.ESR).toBeUndefined();
  });
  it('the datasheet link is the live Nichicon UVR sheet', () => { expect(part.datasheetUrl).toBe('https://www.nichicon.com/getmedia/fbce3bfe-2a92-4d81-8c8d-1bee760e082f/e-uvr.pdf'); });
});
