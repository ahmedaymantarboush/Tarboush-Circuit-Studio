// KY-023 style 2-axis joystick module (Components101 page: GND, +5V, VRx, VRy, SW; two independent 10 kohm potentiometers; SW is a push button).
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { circuit, run, wire } from './golden/harness';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'joystick-2axis')!;
const volts = (props: Record<string, unknown>, o: { vcc?: number | null; load?: [string, number][]; swPull?: number } = {}) => {
  const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [{ id: 'g', kind: 'power-gnd' }, { id: 'j', kind: 'joystick-2axis', props }];
  const ws = [wire('g1', ['g', 'GND'], ['j', 'GND'])];
  if (o.vcc !== null) { comps.push({ id: 'v', kind: 'power-5v', props: { voltage: o.vcc ?? 5 } }); ws.push(wire('v1', ['v', 'OUT'], ['j', 'VCC'])); }
  (o.load ?? []).forEach(([pin, ohm], i) => { comps.push({ id: `l${i}`, kind: 'resistor', props: { resistance: ohm } }); ws.push(wire(`la${i}`, ['j', pin], [`l${i}`, 'A']), wire(`lb${i}`, [`l${i}`, 'B'], ['g', 'GND'])); });
  if (o.swPull) { comps.push({ id: 'p', kind: 'resistor', props: { resistance: o.swPull } }, { id: 'v5', kind: 'power-5v', props: { voltage: 5 } }); ws.push(wire('pa', ['j', 'SW'], ['p', 'A']), wire('pb', ['p', 'B'], ['v5', 'OUT'])); }
  return (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
};

describe('pins, specs, classification', () => {
  it('pins GND, +5V (id VCC), VRx, VRy, SW in the order of the Components101 table (labels are the catalog labels)', () => {
    expect([...part.pins].sort((a, b) => a.offset - b.offset).map((p) => [p.id, p.label])).toEqual([['GND', 'GND'], ['VCC', '+5V'], ['VRX', 'VRx'], ['VRY', 'VRy'], ['SW', 'SW']]);
    expect(part.specs).toMatchObject({ Supply: '5V', Potentiometers: '10k each' });
    expect(part.datasheetUrl).toBe('https://components101.com/modules/joystick-module');
    expect(partCoverage(part as never).level).toBe('electrical');
  });
});

describe('two 10 kohm potentiometers across the supply', () => {
  it('centre: VRx and VRy are half the supply (2.5 V at 5 V)', () => {
    const v = volts({ x: 0.5, y: 0.5 });
    expect(v['j:VRX']).toBeCloseTo(2.5, 2);
    expect(v['j:VRY']).toBeCloseTo(2.5, 2);
  });
  it('the axes are independent: x = 0.2 gives 1 V on VRx and y = 0.9 gives 4.5 V on VRy', () => {
    const v = volts({ x: 0.2, y: 0.9 });
    expect(v['j:VRX']).toBeCloseTo(1, 2);
    expect(v['j:VRY']).toBeCloseTo(4.5, 2);
  });
  it('the output follows the supply, not a fixed 3.3 V: at 3.3 V supply the centre is 1.65 V', () => {
    expect(volts({ x: 0.5, y: 0.5 }, { vcc: 3.3 })['j:VRX']).toBeCloseTo(1.65, 2);
  });
  it('full deflection reaches the rails to within the end clamp (x = 1: above 4.98 V, x = 0: below 0.02 V)', () => {
    expect(volts({ x: 1, y: 0 })['j:VRX']).toBeGreaterThan(4.98);
    expect(volts({ x: 1, y: 0 })['j:VRY']).toBeLessThan(0.02);
  });
  it('the wiper is a real divider: a 10 kohm load from VRx to GND at the centre pulls it to 5 x (5k||10k)/(5k + 5k||10k) = 2 V', () => {
    expect(volts({ x: 0.5, y: 0.5 }, { load: [['VRX', 10000]] })['j:VRX']).toBeCloseTo(2, 2);
  });
  it('unpowered (VCC unwired) the wipers sit at 0 V', () => {
    const v = volts({ x: 0.5, y: 0.5 }, { vcc: null });
    expect(Math.abs(v['j:VRX'])).toBeLessThan(0.01);
    expect(Math.abs(v['j:VRY'])).toBeLessThan(0.01);
  });
});

describe('SW push button (to GND when pressed; polarity UNVERIFIED: the page only says it is a push button)', () => {
  it('released: SW floats and a 10 k pull-up reads 5 V; pressed: SW is shorted to GND and reads 0 V', () => {
    expect(volts({ pressed: false }, { swPull: 10000 })['j:SW']).toBeCloseTo(5, 2);
    expect(Math.abs(volts({ pressed: true }, { swPull: 10000 })['j:SW'])).toBeLessThan(1e-3);
  });
  it('released with nothing attached: SW is not driven (reads 0 V floating, not 3.3 V)', () => {
    expect(volts({ pressed: false })['j:SW'] ?? 0).toBeLessThan(0.05); // an unwired pin has no net voltage at all
  });
});
