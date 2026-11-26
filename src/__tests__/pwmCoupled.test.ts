// PWM averaging assumes one pin toggles an LED's circuit. When ANOTHER PWM pin can change that circuit through an IC, transistor or other part (found by Security: D9 -> 74HC04 -> 220 ohm -> LED, cathode on D10), forcing every PWM pin on/off together is wrong, so the LED keeps the mean-voltage solve and a warning says so.
import { describe, expect, it } from 'vitest';
import { solveCircuitElectricalNetwork, createSpiceMemory, probeStats, type McuRuntimePinMap } from '../simulation/spiceSolver';
import { wire } from './golden/harness';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
const project = (components: object[], wires: ReturnType<typeof wire>[]) =>
  ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'pwm', boards: [uno], fileGroups: { g: [] }, activeBoardId: 'uno', components: components.map((c) => ({ ...c, x: 0, y: 0 })), wires }) as unknown as TcsProject;
const pwm = (duty: number) => ({ mode: 'pwm', digitalHigh: duty > 0, pwmDuty: duty }) as const;
const solve = (p: TcsProject, drives: McuRuntimePinMap) => solveCircuitElectricalNetwork(p, drives, createSpiceMemory(), 0.02, [], []) as any;
const ids = (t: any) => (t.faults ?? []).map((f: any) => f.id);

// D9 -> inverter 1A; inverter 1Y -> 220 ohm -> green LED anode; LED cathode -> D10 (PWM 0.3). The inverter is powered from the board's 5 V and GND.
const coupled = () => project([{ id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
  [wire('1', ['uno', '5V'], ['u', 'VCC']), wire('2', ['uno', 'GND'], ['u', 'GND']), wire('3', ['uno', 'D9'], ['u', '1A']), wire('4', ['u', '1Y'], ['r', 'A']), wire('5', ['r', 'B'], ['d', 'A']), wire('6', ['d', 'K'], ['uno', 'D10'])]);

describe('another PWM pin reaches the LED through an IC (Security fixture)', () => {
  it('no on/off probe is run, the LED keeps the mean-voltage solve, and the warning pwm-coupled-d is raised', () => {
    const b = probeStats.solves;
    const t = solve(coupled(), { 'uno:D9': pwm(0.5), 'uno:D10': pwm(0.3) });
    expect(probeStats.solves - b).toBe(0);
    expect(ids(t)).toContain('pwm-coupled-d');
    expect((t.faults.find((f: any) => f.id === 'pwm-coupled-d').detail as string)).toMatch(/mean/i);
  });
  it('the LED current is not the same 7.9 mA every frame: it follows the solved state as D9 sweeps (0.1, 0.5, 0.9, 0.5, 0.1)', () => {
    const cur = [0.1, 0.5, 0.9, 0.5, 0.1].map((d9) => solve(coupled(), { 'uno:D9': pwm(d9), 'uno:D10': pwm(0.3) }).componentStates.d.currentMa as number);
    expect(cur[0]).toBeCloseTo(cur[4], 6);
    expect(cur[1]).toBeCloseTo(cur[3], 6);
    expect(cur.every((x) => Number.isFinite(x))).toBe(true);
    // the gate output is high for D9 at 0.1 (input 0.5 V mean, below the 0.3 VCC threshold) and low at 0.9, so the LED current differs between the two
    expect(Math.abs(cur[0] - cur[2])).toBeGreaterThan(0.5);
  });
});

describe('the other pin reaches the LED on its other side', () => {
  it('owner D10 on the anode through 220 ohm, D9 -> inverter whose output goes through 220 ohm to the CATHODE: coupled, no probe, warning', () => {
    const p = project([{ id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'r2', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', '5V'], ['u', 'VCC']), wire('2', ['uno', 'GND'], ['u', 'GND']), wire('3', ['uno', 'D9'], ['u', '1A']), wire('4', ['uno', 'D10'], ['r', 'A']), wire('5', ['r', 'B'], ['d', 'A']), wire('6', ['d', 'K'], ['r2', 'A']), wire('7', ['r2', 'B'], ['u', '1Y'])]);
    const b = probeStats.solves;
    const t = solve(p, { 'uno:D9': pwm(0.5), 'uno:D10': pwm(0.3) });
    expect(probeStats.solves - b).toBe(0);
    expect(ids(t)).toContain('pwm-coupled-d');
  });
});

describe('independent PWM pins keep their averaging', () => {
  it('an active-low LED on the 5 V rail with its cathode on D9, and an inverter powered from the same rail with its input on D10 (the rail does not couple them): D9 still averages', () => {
    const p = project([{ id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', '5V'], ['u', 'VCC']), wire('2', ['uno', 'GND'], ['u', 'GND']), wire('3', ['uno', 'D10'], ['u', '1A']), wire('4', ['uno', '5V'], ['d', 'A']), wire('5', ['d', 'K'], ['r', 'A']), wire('6', ['r', 'B'], ['uno', 'D9'])]);
    const b = probeStats.solves;
    const t = solve(p, { 'uno:D9': pwm(0.3), 'uno:D10': pwm(0.5) });
    expect(probeStats.solves - b).toBeGreaterThan(0);
    expect(ids(t).filter((i: string) => i.startsWith('pwm-coupled'))).toEqual([]);
  });
  it('two LEDs on two separate PWM pins, each through its own resistor to ground: both averaged (probes run), no coupled warning', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'r1', kind: 'resistor', props: { resistance: 220 } }, { id: 'r2', kind: 'resistor', props: { resistance: 220 } }, { id: 'd1', kind: 'led-green' }, { id: 'd2', kind: 'led-green' }],
      [wire('1', ['uno', 'D9'], ['r1', 'A']), wire('2', ['r1', 'B'], ['d1', 'A']), wire('3', ['d1', 'K'], ['g', 'GND']), wire('4', ['uno', 'D10'], ['r2', 'A']), wire('5', ['r2', 'B'], ['d2', 'A']), wire('6', ['d2', 'K'], ['g', 'GND'])]);
    const b = probeStats.solves;
    const t = solve(p, { 'uno:D9': pwm(0.3), 'uno:D10': pwm(0.6) });
    expect(probeStats.solves - b).toBeGreaterThan(0);
    expect(ids(t).filter((i: string) => i.startsWith('pwm-coupled'))).toEqual([]);
  });
  it('a PWM LED with an unrelated IC (not wired to it) elsewhere in the project is still averaged', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'd', kind: 'led-green' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND']), wire('4', ['uno', '5V'], ['u', 'VCC']), wire('5', ['uno', 'GND'], ['u', 'GND'])]);
    const b = probeStats.solves;
    solve(p, { 'uno:D9': pwm(0.3) });
    expect(probeStats.solves - b).toBeGreaterThan(0);
  });
});
