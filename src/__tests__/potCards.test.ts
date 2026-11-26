// potentiometer and slide-potentiometer: an ideal three-terminal divider (resistor VCC to SIG of total*(1-pos), SIG to GND of total*pos). The knob position is
// clamped to 0.01..0.99, so the wiper never reaches an end. Sheets: Bourns PTV09 (linear taper, 0.05 W, residual 500 ohm or 1 percent max, +/-20 percent) and
// Bourns PTL (45 mm travel: 0.125 W linear, residual 20 ohm max, +/-20 percent).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const wiper = (kind: string, position: number, total = 10000, load = 0) => {
  const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'p', kind, props: { position, resistance: total } }];
  const wires = [wire('1', ['v', 'OUT'], ['p', 'VCC']), wire('2', ['g', 'GND'], ['p', 'GND'])];
  if (load) { comps.push({ id: 'r', kind: 'resistor', props: { resistance: load } }); wires.push(wire('3', ['p', 'SIG'], ['r', 'A']), wire('4', ['r', 'B'], ['g', 'GND'])); }
  else wires.push(wire('3', ['p', 'SIG'], ['p', 'SIG']));
  return (run(circuit(comps, wires), 5).tel as any).nodeVoltages['p:SIG'] as number;
};
const spec = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!.specs as Record<string, string>;

describe.each(['potentiometer', 'slide-potentiometer'])('%s as an ideal divider', (kind) => {
  it('mid position, unloaded: 2.5 V', () => { expect(wiper(kind, 0.5)).toBeCloseTo(2.5, 3); });
  it('position 0.25 and 0.8 follow pos x 5 V', () => { expect(wiper(kind, 0.25)).toBeCloseTo(1.25, 3); expect(wiper(kind, 0.8)).toBeCloseTo(4.0, 3); });
  it('loaded with an equal resistor the wiper falls to 2.5 V x (R/2 || R) ratio: 10k pot at 0.5 into 10k gives 5 x 0.4 = 2.0 V', () => { expect(wiper(kind, 0.5, 10000, 10000)).toBeCloseTo(2.0, 3); });
  it('a total resistance below 100 ohm is raised to 100 ohm: a 10 ohm pot at 0.5 into 100 ohm gives 2.0 V (not 1.67 V from a 200 ohm floor, not 3.0 V from 10 ohm)', () => { expect(wiper(kind, 0.5, 10, 100)).toBeCloseTo(2.0, 3); });
  it('the wiper never reaches an end: position 0 gives 0.05 V and position 1 gives 4.95 V (the 1 percent clamp)', () => {
    expect(wiper(kind, 0)).toBeCloseTo(0.05, 3); expect(wiper(kind, 1)).toBeCloseTo(4.95, 3);
  });
});
describe('catalog specs follow the Bourns sheets', () => {
  it('PTV09 power is 0.05 W (not 0.2 W)', () => { expect(spec('potentiometer').Power).toBe('0.05 W'); });
  it('PTL 45 mm travel power is 0.125 W', () => { expect(spec('slide-potentiometer').Power).toBe('0.125 W'); });
});
