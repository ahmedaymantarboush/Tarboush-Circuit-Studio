// Op-amp relaxation oscillator and latch goldens. Expected values are closed-form (RC + comparator thresholds),
// not copies of simulator output.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './harness';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });

/** LM358 relaxation oscillator: R1=R2=Rf=10k (thresholds (5+Vout)/3), Rt=10k, Ct=100 nF, rails 0.01 V / 3.5 V. */
function relaxation(simulation?: unknown) {
  const p = circuit([V5, GND, { id: 'o', kind: 'lm358' }, R('rf', 1e4), R('r1', 1e4), R('r2', 1e4), R('rt', 1e4), { id: 'ct', kind: 'capacitor-ceramic', props: { capacitanceUf: 0.1 } }], [
    wire('1', ['v', 'OUT'], ['o', 'VCC']), wire('2', ['o', 'GND'], ['g', 'GND']),
    wire('3', ['v', 'OUT'], ['r1', 'A']), wire('4', ['r1', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1+'], ['r2', 'A']), wire('6', ['r2', 'B'], ['g', 'GND']),
    wire('7', ['o', 'IN1+'], ['rf', 'A']), wire('8', ['rf', 'B'], ['o', 'OUT1']),
    wire('9', ['o', 'OUT1'], ['rt', 'A']), wire('10', ['rt', 'B'], ['o', 'IN1-']), wire('11', ['o', 'IN1-'], ['ct', 'A']), wire('12', ['ct', 'B'], ['g', 'GND'])]);
  if (simulation) (p as unknown as { simulation: unknown }).simulation = simulation;
  return p;
}

/** Bistable comparator latch: thresholds (5+Vout)/3 = 1.67 V (low) and 2.83 V (high), reference 2.25 V sits between them,
 *  so both rails are stable and the linear solution (1.75 V) is the unstable middle: nothing says which rail to take. */
function balancedLatch(simulation?: unknown) {
  const p = circuit([V5, GND, { id: 'o', kind: 'lm358' }, R('rf', 1e4), R('r1', 1e4), R('r2', 1e4), R('ra', 11e3), R('rb', 9e3)], [
    wire('1', ['v', 'OUT'], ['o', 'VCC']), wire('2', ['o', 'GND'], ['g', 'GND']),
    wire('3', ['v', 'OUT'], ['r1', 'A']), wire('4', ['r1', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1+'], ['r2', 'A']), wire('6', ['r2', 'B'], ['g', 'GND']),
    wire('7', ['o', 'IN1+'], ['rf', 'A']), wire('8', ['rf', 'B'], ['o', 'OUT1']),
    wire('9', ['v', 'OUT'], ['ra', 'A']), wire('10', ['ra', 'B'], ['o', 'IN1-']), wire('11', ['o', 'IN1-'], ['rb', 'A']), wire('12', ['rb', 'B'], ['g', 'GND'])]);
  if (simulation) (p as unknown as { simulation: unknown }).simulation = simulation;
  return p;
}

describe('golden: op-amp relaxation oscillator', () => {
  it('self-starts with no noise setting and runs at the closed-form period', () => {
    const dt = 1e-4;
    const { trace } = run(relaxation(), 400, dt);
    const vs = trace.map((t) => t.nodeVoltages['o:OUT1']);
    const rises: number[] = [];
    for (let i = 1; i < vs.length; i++) if (vs[i] > 2 && vs[i - 1] <= 2) rises.push(i);
    expect(rises.length).toBeGreaterThanOrEqual(15);
    expect(Math.max(...vs)).toBeGreaterThan(3.4);
    expect(Math.min(...vs)).toBeLessThan(0.1);
    // Period: RC = 10k * 100 nF = 1 ms. Thresholds (5+Vout)/3: high-phase ln((3.5-1.670)/(3.5-2.833)) ms,
    // low-phase ln((2.833-0.01)/(1.670-0.01)) ms -> 1.0097 + 0.5306 = 1.540 ms.
    const tHigh = Math.log((3.5 - 5.01 / 3) / (3.5 - 8.5 / 3));
    const tLow = Math.log((8.5 / 3 - 0.01) / (5.01 / 3 - 0.01));
    const expected = (tHigh + tLow) * 1e-3;
    const measured = ((rises[rises.length - 1] - rises[0]) / (rises.length - 1)) * dt;
    expect(Math.abs(measured - expected) / expected).toBeLessThan(0.15);
  });

  it('the simulation.noise setting is off by default: same circuit with enabled:false is bit-identical', () => {
    const a = run(relaxation(), 60, 1e-4).trace.map((t) => t.nodeVoltages['o:OUT1']);
    const b = run(relaxation({ noise: { enabled: false, seed: 7 } }), 60, 1e-4).trace.map((t) => t.nodeVoltages['o:OUT1']);
    expect(b).toEqual(a);
  });
});

describe('golden: bistable comparator latch (no input decides the start state)', () => {
  const out = (sim?: unknown) => run(balancedLatch(sim), 5, 1e-3).tel.nodeVoltages['o:OUT1'];

  it('without the noise setting it resolves to a rail (never parks on the unstable middle), deterministically', () => {
    const v = out();
    expect(v < 0.05 || v > 3.45).toBe(true);
    expect(out()).toBe(v);
  });

  it('with noise enabled it latches to a rail, deterministically per seed, and seeds can pick either side', () => {
    const rails = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => out({ noise: { enabled: true, seed } }));
    for (const v of rails) expect(v < 0.05 || v > 3.45).toBe(true);
    expect(rails.map((_, i) => out({ noise: { enabled: true, seed: i + 1 } }))).toEqual(rails);
    expect(rails.some((v) => v > 3.45)).toBe(true);
    expect(rails.some((v) => v < 0.05)).toBe(true);
  });
});
