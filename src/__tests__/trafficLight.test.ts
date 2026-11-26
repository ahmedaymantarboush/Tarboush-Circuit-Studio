// Traffic light module: three LEDs (red, yellow, green), each behind a series resistor from its pin, cathodes on GND.
// LED junctions use the catalog's led-red / led-yellow / led-green forward voltages (Kingbright sheets, see those cards); the 330 ohm series resistor is a MODULE ASSUMPTION (no opened source), so the card is generic-model with that value declared.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { circuit, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const NVT = 2 * 0.025852;
/** Closed form: V = I R + Vj(I), Vj = Vf + nVt ln(I / 15 mA) (the solver's LED point, ideality 2). Fixed-point iteration. */
const expectedMa = (vs: number, vf: number, r = 330) => {
  let i = (vs - vf) / r;
  for (let n = 0; n < 60; n++) i = (vs - (vf + NVT * Math.log(Math.max(i, 1e-9) / 0.015))) / r;
  return i * 1000;
};
const vfOf = (kind: string) => Number(part(kind).defaultProps.forwardVoltage);
const drive = (volts: Partial<Record<'R' | 'Y' | 'G', number>>) => {
  const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [{ id: 'g', kind: 'power-gnd' }, { id: 't', kind: 'traffic-light' }];
  const ws = [wire('g1', ['g', 'GND'], ['t', 'GND'])];
  for (const [pin, v] of Object.entries(volts)) { comps.push({ id: `v${pin}`, kind: 'power-5v', props: { voltage: v } }); ws.push(wire(`w${pin}`, [`v${pin}`, 'OUT'], ['t', pin]), wire(`x${pin}`, ['g', 'GND'], [`v${pin}`, 'GND'])); }
  return (run(circuit(comps, ws), 3).tel as any);
};

describe('pins and specs', () => {
  it('pins GND, R, Y, G unchanged; Kingbright link kept; the 330 ohm value is shown as an assumption, not a datasheet figure', () => {
    expect(part('traffic-light').pins.map((p) => p.id)).toEqual(['GND', 'R', 'Y', 'G']);
    expect(part('traffic-light').specs.Resistors).toMatch(/assum/i);
    expect(partCoverage(part('traffic-light') as never).level).toBe('electrical');
  });
  it('the red/yellow/green junction voltages are the catalog values of led-red (1.85), led-yellow (1.95) and led-green (2.0)', () => {
    expect([vfOf('led-red'), vfOf('led-yellow'), vfOf('led-green')]).toEqual([1.85, 1.95, 2.0]);
  });
});

describe('each channel is an LED behind 330 ohm', () => {
  for (const [pin, kind, key] of [['R', 'led-red', 'redOn'], ['Y', 'led-yellow', 'yellowOn'], ['G', 'led-green', 'greenOn']] as const) {
    for (const vs of [5, 3.3]) {
      it(`${pin} at ${vs} V: current matches V = I x 330 + junction drop, and the channel reports on`, () => {
        const t = drive({ [pin]: vs });
        const want = expectedMa(vs, vfOf(kind));
        expect(t.componentStates.t[`${pin}Ma`]).toBeCloseTo(want, 1);
        expect(t.componentStates.t[key]).toBe(true);
      });
    }
  }
  it('channels are independent: only R driven means Y and G are off and carry no current', () => {
    const t = drive({ R: 5 });
    expect(t.componentStates.t.redOn).toBe(true);
    expect(t.componentStates.t.yellowOn).toBe(false);
    expect(t.componentStates.t.greenOn).toBe(false);
    expect(t.componentStates.t.YMa).toBeCloseTo(0, 2);
    expect(t.componentStates.t.GMa).toBeCloseTo(0, 2);
  });
  it('1.8 V on a pin is below the LED knee: about no current and the channel is off (the old model called it on at > 1.8 V)', () => {
    const t = drive({ R: 1.8 });
    expect(t.componentStates.t.RMa).toBeLessThan(0.5);
    expect(t.componentStates.t.redOn).toBe(false);
  });
  it('all three lit: the supply total rises by the sum of the three currents', () => {
    const base = drive({ R: 0 }).totalCurrentMa;
    const t = drive({ R: 5, Y: 5, G: 5 });
    const sum = t.componentStates.t.RMa + t.componentStates.t.YMa + t.componentStates.t.GMa;
    expect(sum).toBeGreaterThan(25);
    expect(t.totalCurrentMa - base).toBeCloseTo(sum, 1);
  });
  it('a module with only GND wired (pins unused) raises no floating-subnet fault', () => {
    const t = (run(circuit([{ id: 'g', kind: 'power-gnd' }, { id: 't', kind: 'traffic-light' }], [wire('g1', ['g', 'GND'], ['t', 'GND'])]), 3).tel as any);
    expect((t.faults ?? []).map((f: any) => f.id)).toEqual([]);
  });
  it('a pin wired to the supply with no GND wired does not light anything and does not crash', () => {
    const t = (run(circuit([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 't', kind: 'traffic-light' }], [wire('a', ['v', 'OUT'], ['t', 'R']), wire('b', ['g', 'GND'], ['v', 'GND'])]), 3).tel as any);
    expect(t.componentStates.t.redOn).toBe(false);
  });
});
