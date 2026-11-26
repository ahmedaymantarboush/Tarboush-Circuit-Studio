// PWM pins into LEDs: average current = duty x on-state current (the mean-voltage solve alone shows a 3.2 V LED dark below about 62 percent duty).
// Node voltages stay the mean (what a meter reads); only LED current, brightness and the supply total follow the on/off average.
import { describe, expect, it } from 'vitest';
import { solveCircuitElectricalNetwork, createSpiceMemory, probeStats, type McuRuntimePinMap } from '../simulation/spiceSolver';
import { wire } from './golden/harness';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
const project = (components: object[], wires: ReturnType<typeof wire>[]) =>
  ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'pwm', boards: [uno], fileGroups: { g: [] }, activeBoardId: 'uno', components: components.map((c) => ({ ...c, x: 0, y: 0 })), wires }) as unknown as TcsProject;
const pwm = (duty: number) => ({ mode: 'pwm', digitalHigh: duty > 0, pwmDuty: duty }) as const;
const solve = (p: TcsProject, drives: McuRuntimePinMap, frames = 1) => {
  const mem = createSpiceMemory();
  let t: any;
  for (let i = 0; i < frames; i++) t = solveCircuitElectricalNetwork(p, drives, mem, 0.02, [], []);
  return t;
};
const ledRig = (kind: string, ohms: number, props: Record<string, unknown> = {}) =>
  project([{ id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'd', kind, props }],
    [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])]);

describe('PWM average into a single LED', () => {
  it('green LED through 220 ohm at 30 percent: current is 0.3 x the on-state current and it is visibly lit (was dark)', () => {
    const p = ledRig('led-green', 220);
    const on = solve(p, { 'uno:D9': pwm(1) }).componentStates.d.currentMa as number;
    expect(on).toBeGreaterThan(5);
    const t = solve(p, { 'uno:D9': pwm(0.3) });
    expect(Math.abs(t.componentStates.d.currentMa - 0.3 * on)).toBeLessThan(0.05 * 0.3 * on + 0.02);
    expect(t.componentStates.d.brightness).toBeGreaterThanOrEqual(0.1);
    expect(t.componentStates.d.lit).toBe(true);
  });
  it('current rises with duty and is 0.1/0.5/0.9 x the on current; the supply total follows the same average', () => {
    const p = ledRig('led-blue', 220);
    const on = solve(p, { 'uno:D9': pwm(1) });
    const base = solve(p, { 'uno:D9': pwm(0) });
    let last = -1;
    for (const d of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const t = solve(p, { 'uno:D9': pwm(d) });
      const i = t.componentStates.d.currentMa as number;
      expect(i).toBeGreaterThan(last);
      last = i;
      expect(Math.abs(i - d * on.componentStates.d.currentMa)).toBeLessThan(0.05 * d * on.componentStates.d.currentMa + 0.02);
      expect(Math.abs(t.totalCurrentMa - base.totalCurrentMa - i)).toBeLessThan(0.1 * i + 0.05);
    }
  });
  it('node voltages stay the mean: the LED node of a 30 percent pin is the mean-voltage solve, not the on-state voltage', () => {
    const t = solve(ledRig('led-green', 220), { 'uno:D9': pwm(0.3) });
    expect(t.nodeVoltages['uno:D9']).toBeLessThan(1.6);
    expect(t.nodeVoltages['uno:D9']).toBeGreaterThan(1.4);
  });
  it('overcurrent is judged on the ON current: a red LED on 22 ohm at 10 percent averages 14 mA but peaks near 130 mA, so it still warns', () => {
    const t = solve(ledRig('led-red', 22), { 'uno:D9': pwm(0.1) });
    expect((t.faults ?? []).map((f: any) => f.id)).toContain('led-overcurrent-d');
  });
  it('duty 0 and 1 start no probe and equal a plain digital output', () => {
    const p = ledRig('led-green', 220);
    for (const [d, high] of [[0, false], [1, true]] as const) {
      const b = probeStats.solves;
      const a = solve(p, { 'uno:D9': pwm(d) });
      expect(probeStats.solves - b).toBe(0);
      const o = solve(p, { 'uno:D9': { mode: 'output', digitalHigh: high, pwmDuty: 0 } });
      expect(JSON.stringify(a.componentStates.d)).toBe(JSON.stringify(o.componentStates.d));
      expect(a.totalCurrentMa).toBe(o.totalCurrentMa);
    }
  });
  it('conditioning sweep: duty 0 to 1 in 5 percent steps, no non-convergence, current never decreases, finite voltages', () => {
    const p = ledRig('led-white', 150);
    let last = -1;
    for (let k = 0; k <= 20; k++) {
      const t = solve(p, { 'uno:D9': pwm(k / 20) });
      expect((t.faults ?? []).map((f: any) => f.id)).not.toContain('non-convergence');
      for (const v of Object.values(t.nodeVoltages)) expect(Number.isFinite(v as number)).toBe(true);
      expect(t.componentStates.d.currentMa).toBeGreaterThanOrEqual(last - 1e-9);
      last = t.componentStates.d.currentMa;
    }
  });
});

describe('probe budget and shared paths', () => {
  it('a PWM LED costs exactly two extra solves per pass (all PWM on, all PWM off); an LM35 on the rail adds probe A, three in all (bound four per pass)', () => {
    const b = probeStats.solves;
    solve(ledRig('led-green', 220), { 'uno:D9': pwm(0.3) });
    expect(probeStats.solves - b).toBe(2);
    const withSensor = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 's', kind: 'lm35' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['s', 'VCC']), wire('5', ['s', 'GND'], ['g', 'GND'])]);
    const b2 = probeStats.solves;
    solve(withSensor, { 'uno:D9': pwm(0.3) });
    const n = probeStats.solves - b2;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(4);
  });
  it('two PWM pins reaching one LED through resistors: no attribution, warning pwm-shared-path-d, and no PWM probe', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'r1', kind: 'resistor', props: { resistance: 220 } }, { id: 'r2', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', 'D9'], ['r1', 'A']), wire('2', ['uno', 'D10'], ['r2', 'A']), wire('3', ['r1', 'B'], ['d', 'A']), wire('4', ['r2', 'B'], ['d', 'A']), wire('5', ['d', 'K'], ['g', 'GND'])]);
    const b = probeStats.solves;
    const t = solve(p, { 'uno:D9': pwm(0.3), 'uno:D10': pwm(0.6) });
    expect(probeStats.solves - b).toBe(0);
    expect((t.faults ?? []).map((f: any) => f.id)).toContain('pwm-shared-path-d');
  });
  it('an LED on a fixed 5 V rail through a resistor, with an unrelated PWM pin elsewhere, is not attributed and costs no probe', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }, { id: 'r2', kind: 'resistor', props: { resistance: 1000 } }],
      [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND']), wire('4', ['uno', 'D9'], ['r2', 'A']), wire('5', ['r2', 'B'], ['g', 'GND'])]);
    const b = probeStats.solves;
    solve(p, { 'uno:D9': pwm(0.3) });
    expect(probeStats.solves - b).toBe(0);
  });
});

describe('RGB LED channels', () => {
  it('three channels at 30, 60 and 90 percent each carry duty x their own on-state current (independent clusters)', () => {
    const rig = project([{ id: 'g', kind: 'power-gnd' }, { id: 'rr', kind: 'resistor', props: { resistance: 220 } }, { id: 'rg', kind: 'resistor', props: { resistance: 150 } }, { id: 'rb', kind: 'resistor', props: { resistance: 150 } }, { id: 'l', kind: 'led-rgb' }],
      [wire('1', ['uno', 'D9'], ['rr', 'A']), wire('2', ['rr', 'B'], ['l', 'R']), wire('3', ['uno', 'D10'], ['rg', 'A']), wire('4', ['rg', 'B'], ['l', 'G']), wire('5', ['uno', 'D11'], ['rb', 'A']), wire('6', ['rb', 'B'], ['l', 'B']), wire('7', ['l', 'GND'], ['g', 'GND'])]);
    const full = solve(rig, { 'uno:D9': pwm(1), 'uno:D10': pwm(1), 'uno:D11': pwm(1) }).componentStates.l;
    const t = solve(rig, { 'uno:D9': pwm(0.3), 'uno:D10': pwm(0.6), 'uno:D11': pwm(0.9) }).componentStates.l;
    for (const [ch, d] of [['r', 0.3], ['g', 0.6], ['b', 0.9]] as const) {
      expect(full[ch]).toBeGreaterThan(30);
      expect(Math.abs(t[ch] - d * full[ch])).toBeLessThan(0.06 * d * full[ch] + 2);
    }
  });
});

describe('attribution limits and active-low drive', () => {
  it('active-low: LED anode on 5 V, cathode through 220 ohm to the PWM pin: it is lit in the OFF part, so current is (1 - duty) x the on-state current', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['uno', 'D9'])]);
    const full = solve(p, { 'uno:D9': { mode: 'output', digitalHigh: false, pwmDuty: 0 } }).componentStates.d.currentMa as number;
    expect(full).toBeGreaterThan(5);
    const t = solve(p, { 'uno:D9': pwm(0.3) }).componentStates.d.currentMa as number;
    expect(Math.abs(t - 0.7 * full)).toBeLessThan(0.05 * 0.7 * full + 0.02);
  });
  it('the search stops at a fixed 5 V net: a PWM pin with a pull-up to the rail does not own an LED that is only on the rail', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 'rp', kind: 'resistor', props: { resistance: 10000 } }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', 'D9'], ['rp', 'A']), wire('2', ['rp', 'B'], ['v', 'OUT']), wire('3', ['v', 'OUT'], ['r', 'A']), wire('4', ['r', 'B'], ['d', 'A']), wire('5', ['d', 'K'], ['g', 'GND'])]);
    const b = probeStats.solves;
    solve(p, { 'uno:D9': pwm(0.3) });
    expect(probeStats.solves - b).toBe(0);
  });
});

describe('probes leave the real state alone', () => {
  it('a PWM frame with probes advances the memory clock by one step only, and an RC node after 10 frames equals the same circuit with the pin held at its mean', () => {
    const rc = (name: string) => project([{ id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }, { id: 'rl', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND']), wire('4', ['uno', 'D10'], ['rl', 'A']), wire('5', ['rl', 'B'], ['d', 'A']), wire('6', ['d', 'K'], ['g', 'GND'])].map((w) => (name ? w : w)));
    const p = rc('x');
    const mem = createSpiceMemory();
    const t0 = mem.simTimeSec;
    solveCircuitElectricalNetwork(p, { 'uno:D9': pwm(0.5), 'uno:D10': pwm(0.3) }, mem, 0.02, [], []);
    expect(mem.simTimeSec - t0).toBeCloseTo(0.02, 9);
    const a = createSpiceMemory();
    const b = createSpiceMemory();
    let ta: any, tb: any;
    for (let i = 0; i < 10; i++) {
      ta = solveCircuitElectricalNetwork(p, { 'uno:D9': pwm(0.5), 'uno:D10': pwm(0.3) }, a, 0.02, [], []);
      tb = solveCircuitElectricalNetwork(p, { 'uno:D9': pwm(0.5), 'uno:D10': { mode: 'output', digitalHigh: false, pwmDuty: 0 } }, b, 0.02, [], []);
    }
    expect(ta.nodeVoltages['c:A']).toBeGreaterThan(0.5);
    expect(ta.nodeVoltages['c:A']).toBe(tb.nodeVoltages['c:A']);
  });
});

describe('Security round: active-low overcurrent, failed probes, pins not nets', () => {
  const ids = (t: any) => (t.faults ?? []).map((f: any) => f.id);
  it('active-low single LED: 5 V, red LED, 22 ohm to the pin at 90 percent averages 14 mA but carries about 138 mA while the pin is low, so it warns, and the title prints the peak', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 22 } }, { id: 'd', kind: 'led-red' }],
      [wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['uno', 'D9'])]);
    const t = solve(p, { 'uno:D9': pwm(0.9) });
    expect(t.componentStates.d.currentMa).toBeLessThan(30);
    expect(ids(t)).toContain('led-overcurrent-d');
    const title = t.faults.find((f: any) => f.id === 'led-overcurrent-d').title as string;
    expect(Number(/: (\d+) mA/.exec(title)![1])).toBeGreaterThan(100);
  });
  it('active-low common-anode RGB channel and bar-graph segment also warn on the pin-low current, and print the peak', () => {
    const rgb = project([{ id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 22 } }, { id: 'l', kind: 'led-rgb', props: { commonAnode: true } }],
      [wire('1', ['v', 'OUT'], ['l', 'VCC']), wire('2', ['l', 'R'], ['r', 'A']), wire('3', ['r', 'B'], ['uno', 'D9'])]);
    const t = solve(rgb, { 'uno:D9': pwm(0.9) });
    expect(ids(t)).toContain('led-overcurrent-l-R');
    expect(Number(/: (\d+) mA/.exec(t.faults.find((f: any) => f.id === 'led-overcurrent-l-R').title)![1])).toBeGreaterThan(30);
    const bar = project([{ id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 22 } }, { id: 'b', kind: 'led-bar-graph' }],
      [wire('1', ['v', 'OUT'], ['b', 'A1']), wire('2', ['b', 'K1'], ['r', 'A']), wire('3', ['r', 'B'], ['uno', 'D9'])]);
    const tb = solve(bar, { 'uno:D9': pwm(0.9) });
    expect(ids(tb)).toContain('led-overcurrent-b-1');
    expect(Number(/: (\d+) mA/.exec(tb.faults.find((f: any) => f.id === 'led-overcurrent-b-1').title)![1])).toBeGreaterThan(30);
  });
  it('a PWM probe that does not converge is rejected: at every iteration cap the current is finite and sane, and a failed probe leaves the mean result with a pwm-probe-failed warning, including a cap where the main solve is clean and only the probe fails', () => {
    const p = ledRig('led-green', 220);
    const mean = solve(p, { 'uno:D9': pwm(0.3) }).componentStates.d.currentMa as number;
    let sawProbeFail = false;
    for (let cap = 2; cap <= 12; cap++) {
      const mem = createSpiceMemory();
      const t: any = solveCircuitElectricalNetwork(p, { 'uno:D9': pwm(0.3) }, mem, 0.02, [], [], { maxIterations: cap });
      const cur = t.componentStates.d.currentMa as number;
      expect(Number.isFinite(cur)).toBe(true);
      expect(cur).toBeLessThan(60);
      if (ids(t).includes('pwm-probe-failed-d')) { expect(cur).toBeLessThan(mean + 1e-9); if (!ids(t).includes('non-convergence')) sawProbeFail = true; }
    }
    expect(sawProbeFail).toBe(true);
  });
  it('two PWM pins on ONE net (D10 wired to D9) with different or equal duties: two owners, mean result and pwm-shared-path warning, no probe', () => {
    for (const [d1, d2] of [[0.3, 0.6], [0.5, 0.5]]) {
      const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
        [wire('1', ['uno', 'D9'], ['uno', 'D10']), wire('2', ['uno', 'D9'], ['r', 'A']), wire('3', ['r', 'B'], ['d', 'A']), wire('4', ['d', 'K'], ['g', 'GND'])]);
      const b = probeStats.solves;
      const t = solve(p, { 'uno:D9': pwm(d1), 'uno:D10': pwm(d2) });
      expect(probeStats.solves - b).toBe(0);
      expect(ids(t)).toContain('pwm-shared-path-d');
    }
  });
  it('active-low red LED on 4.7 k at iteration caps 13 and 14: main solve is clean, a probe fails, and the result is rejected (mean result plus pwm-probe-failed)', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'r', kind: 'resistor', props: { resistance: 4700 } }, { id: 'd', kind: 'led-red' }],
      [wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['uno', 'D9'])]);
    for (const cap of [13, 14]) {
      const t: any = solveCircuitElectricalNetwork(p, { 'uno:D9': pwm(0.3) }, createSpiceMemory(), 0.02, [], [], { maxIterations: cap });
      expect(ids(t)).not.toContain('non-convergence');
      expect(ids(t)).toContain('pwm-probe-failed-d');
      expect(t.componentStates.d.currentMa).toBeLessThan(1);
    }
  });
});
