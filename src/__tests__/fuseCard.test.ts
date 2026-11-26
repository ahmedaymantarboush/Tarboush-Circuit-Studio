// fuse-500ma (Littelfuse 60R050 PolySwitch): Ihold 0.50 A, Itrip 1.00 A, Vmax 60 V, Imax 40 A, Pd 0.77 W, trips in 4.0 s max at 2.5 A, R 0.500 ohm min and 1.170 ohm max after trip/reflow (Littelfuse 60R series sheet, 2010).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'fuse-500ma')!;
/** 5 V through the fuse into a load resistor to GND. */
const load = (rLoad: number) => {
  const { tel } = run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'f', kind: 'fuse-500ma' }, { id: 'r', kind: 'resistor', props: { resistance: rLoad } }], [
    wire('1', ['v', 'OUT'], ['f', '1']), wire('2', ['f', '2'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
  return { tel, faults: tel.faults.filter((x) => x.id.includes('fuse')), mA: (tel.componentStates as any).f?.currentMa as number | undefined };
};
describe('fuse 60R050 current reporting and limits', () => {
  it('below the hold current (49 mA) there is no fuse fault and the fuse reports its current', () => {
    const x = load(100);
    expect(x.faults).toHaveLength(0);
    expect(x.mA).toBeGreaterThan(48);
    expect(x.mA).toBeLessThan(50);
  });
  it('between hold 0.50 A and trip 1.00 A (about 0.59 A) a warning says the current is above the hold current and the model does not trip', () => {
    const x = load(8);
    expect(x.faults).toHaveLength(1);
    expect(x.faults[0].id).toBe('fuse-above-hold-f');
    expect(x.faults[0].detail).toContain('hold current 0.50 A');
    expect(x.faults[0].detail).toContain('does not trip');
  });
  it('at or above the trip current 1.00 A (about 1.4 A) the warning names the trip current', () => {
    const x = load(3);
    expect(x.faults).toHaveLength(1);
    expect(x.faults[0].id).toBe('fuse-above-trip-f');
    expect(x.faults[0].detail).toContain('trip current 1.00 A');
    expect(x.faults[0].detail).toContain('does not trip');
  });
  it('current just under the hold current (0.45 A) is quiet: the 0.5 ohm fuse and 10.5 ohm load', () => {
    expect(load(10.5).faults).toHaveLength(0);
  });
});
describe('fuse catalog', () => {
  it('specs and link: 60R050, Ihold 0.50 A, Itrip 1.00 A, Vmax 60 V, Imax 40 A, Pd 0.77 W, Rmin 0.5 and R1max 1.17 ohm, Farnell 578265 sheet', () => {
    expect(part.partNumber).toBe('60R050');
    expect(part.datasheetUrl).toBe('https://www.farnell.com/datasheets/578265.pdf');
    const s = JSON.stringify(part.specs);
    for (const t of ['0.50 A', '1.00 A', '60 V', '40 A', '0.77 W', '0.500', '1.170']) expect(s).toContain(t);
    expect(part.defaultProps.ptcHoldMa).toBe(500);
    expect(part.defaultProps.ptcTripMa).toBe(1000);
    expect(part.defaultProps.resistance).toBe(0.5);
  });
});
