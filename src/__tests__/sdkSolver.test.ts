// Simulation team: SDK parts running inside the real solver (registry lookup, kernels, behavior bridge).
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';
import { getRegisteredPart } from '../parts/registry';


const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };

describe('sdk parts in the solver', () => {
  it('SDK part folders register through the glob (ntc-3950 reference part)', () => {
    const mod = getRegisteredPart('ntc-3950');
    expect(mod?.electrical?.type).toBe('primitive');
    expect(mod?.part.accuracy).toBe('generic-model');
  });

  it('primitive NTC: divider reads 2.5 V at 25 C and ~0.49 V at 85 C (beta equation live)', () => {
    const mk = (temperatureC: number) =>
      circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'ntc', kind: 'ntc-3950', props: { temperatureC } }], [
        wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['ntc', 'A']), wire('3', ['ntc', 'B'], ['g', 'GND'])]);
    expect(near(run(mk(25)).tel.nodeVoltages['ntc:A'], 2.5, 0.02)).toBe(true);
    expect(near(run(mk(85)).tel.nodeVoltages['ntc:A'], 5 * 1087 / (1e4 + 1087), 0.03)).toBe(true);
  });

  it('SDK and legacy parts mix in one circuit; legacy path untouched', () => {
    const { tel } = run(
      circuit([V5, GND, { id: 'r1', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'r2', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'ntc', kind: 'ntc-3950' }], [
        wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND']),
        wire('4', ['r1', 'B'], ['ntc', 'A']), wire('5', ['ntc', 'B'], ['g', 'GND'])]));
    // divider with 10k || 10k NTC at 25C as lower leg: 5k -> 5*5k/15k = 1.667 V
    expect(near(tel.nodeVoltages['r1:B'], 5 / 3, 0.02)).toBe(true);
  });

});

describe('behavior bridge (host level, fake env)', () => {
  it('drivePin stamps a voltage behind a resistance; readPin reads nodeV', async () => {
    const { registerBehaviorModule: reg } = await import('../simulation/models/host');
    reg('fake-part', {
      create: () => ({
        step(ctx: { now: number; drivePin: (p: string, v: number, r: number) => void }) {
          expect(ctx.now).toBeGreaterThanOrEqual(0);
          ctx.drivePin('OUT', 3, 100);
        },
      }),
    });
    // Wire a fake part into a real project via the SDK model map used by the solver:
    // kind resolves through the registry only for folder parts, so this test drives the host directly.
    const stamps: Array<[number, number, number]> = [];
    const currents: Array<[number, number, number]> = [];
    const env = {
      compId: 'd', kind: 'fake-part', props: {}, iter: 0, dt: 0.02, simTime: 0.02,
      nodeV: [0, 1.5],
      pinNode: (p: string) => (p === 'OUT' ? 1 : 0),
      internalNode: () => 0,
      stampConductance: (a: number, b: number, r: number) => stamps.push([a, b, r]),
      stampCurrentSource: (a: number, b: number, i: number) => currents.push([a, b, i]),
      state: {} as Record<string, number>,
      behaviors: {} as Record<string, never>,
    };
    const { stampSdkModel } = await import('../simulation/models/host');
    stampSdkModel({ type: 'behavioral', bus: 'analog' }, env as never);
    expect(stamps).toEqual([[1, 0, 100]]);
    expect(currents).toEqual([[1, 0, 0.03]]);
  });
});
