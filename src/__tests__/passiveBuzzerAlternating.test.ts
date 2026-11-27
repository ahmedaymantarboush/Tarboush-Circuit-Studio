// A passive piezo makes sound only from an alternating drive. A steady DC level (even above the old 1.5 V display threshold) is silent.
// PKM13EPYH4000-A0 sheet: SPL is given at +-1.5 V o-p, 4 kHz square (docs/validation/buzzer-passive.md).
import { describe, expect, it } from 'vitest';
import { solveCircuitElectricalNetwork, createSpiceMemory, type McuRuntimePinMap } from '../simulation/spiceSolver';
import { wire } from './golden/harness';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
const project = (components: object[], wires: ReturnType<typeof wire>[]) =>
  ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'pz', boards: [uno], fileGroups: { g: [] }, activeBoardId: 'uno', components: components.map((c) => ({ ...c, x: 0, y: 0 })), wires }) as unknown as TcsProject;
const direct = (kind = 'buzzer-passive') => project([{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind }], [wire('1', ['uno', 'D9'], ['b', '+']), wire('2', ['b', '-'], ['g', 'GND'])]);
const viaR = () => project([{ id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }, { id: 'b', kind: 'buzzer-passive' }],
  [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['b', '+']), wire('3', ['b', '-'], ['g', 'GND'])]);
const level = (high: boolean) => ({ mode: 'output', digitalHigh: high, pwmDuty: 0 }) as const;
const pwm = (duty: number) => ({ mode: 'pwm', digitalHigh: true, pwmDuty: duty }) as const;
const frames = (p: TcsProject, drives: McuRuntimePinMap[], mem = createSpiceMemory()) => {
  let t: any;
  for (const d of drives) t = solveCircuitElectricalNetwork(p, d, mem, 0.02, [], []);
  return t.componentStates.b;
};
const rep = (d: McuRuntimePinMap, n: number) => Array.from({ length: n }, () => ({ ...d }));

describe('passive piezo display state follows an alternating drive', () => {
  it('steady 5 V from a pin stays silent (was flagged sounding above 1.5 V)', () => {
    const s = frames(direct(), rep({ 'uno:D9': level(true) }, 30));
    expect(s.voltage).toBeGreaterThan(4.5);
    expect(s.active).toBe(false);
  });
  it('steady 5 V from a supply rail stays silent', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'buzzer-passive' }], [wire('1', ['v', 'OUT'], ['b', '+']), wire('2', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({}, 30)).active).toBe(false);
  });
  it('a PWM pin (what tone() sets: duty 0.5) sounds, directly and through a series resistor', () => {
    expect(frames(direct(), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
    expect(frames(viaR(), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
  });
  it('duty 0 and duty 1 are plain levels: silent', () => {
    expect(frames(direct(), rep({ 'uno:D9': pwm(1) }, 30)).active).toBe(false);
    expect(frames(direct(), rep({ 'uno:D9': pwm(0) }, 30)).active).toBe(false);
  });
  it('a pin toggled every frame (a sketch bit-banging a tone) sounds', () => {
    const d = Array.from({ length: 12 }, (_, i) => ({ 'uno:D9': level(i % 2 === 0) }));
    expect(frames(direct(), d).active).toBe(true);
  });
  it('one switch-on step (low, then high and held) is a DC change, not an alternating drive: silent right after the step', () => {
    expect(frames(direct(), [...rep({ 'uno:D9': level(false) }, 10), ...rep({ 'uno:D9': level(true) }, 2)]).active).toBe(false);
  });
  it('a one-way ramp (0 V, 2 V, 4 V, held) never reverses, so it is silent', () => {
    const dac = (v: number) => ({ 'uno:D9': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v } }) as unknown as McuRuntimePinMap;
    expect(frames(direct(), [dac(0), dac(0), dac(2), dac(4), dac(4)]).active).toBe(false);
    expect(frames(direct(), [dac(0), dac(2), dac(0), dac(2)]).active).toBe(true);
  });
  it('an unrelated resistor from the PWM pin to ground does not make a piezo across 5 V / GND sound (no walk through ground or supply nets)', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND']), wire('3', ['v', 'OUT'], ['b', '+']), wire('4', ['b', '-'], ['g', 'GND'])]);
    const s = frames(p, rep({ 'uno:D9': pwm(0.5) }, 5));
    expect(s.voltage).toBeGreaterThan(4.9);
    expect(s.active).toBe(false);
  });
  it('both piezo terminals on the same PWM net see no differential swing: silent', () => {
    const p = project([{ id: 'b', kind: 'buzzer-passive' }], [wire('1', ['uno', 'D9'], ['b', '+']), wire('2', ['uno', 'D9'], ['b', '-'])]);
    const s = frames(p, rep({ 'uno:D9': pwm(0.5) }, 5));
    expect(s.voltage).toBeLessThan(0.01);
    expect(s.active).toBe(false);
  });
  it('a resistive divider after the PWM pin attenuates the swing: 5 V peak through 1 kohm over 330 ohm is about 1.2 V o-p, under the 1.5 V level, silent; without the divider it sounds', () => {
    const div = (rg: number) => project([{ id: 'g', kind: 'power-gnd' }, { id: 'r1', kind: 'resistor', props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', props: { resistance: rg } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r1', 'A']), wire('2', ['r1', 'B'], ['b', '+']), wire('3', ['r1', 'B'], ['r2', 'A']), wire('4', ['r2', 'B'], ['g', 'GND']), wire('5', ['b', '-'], ['g', 'GND'])]);
    expect(frames(div(330), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
    expect(frames(div(10000), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
  });
  it('an unrelated PWM load on the 5 V rail does not make a piezo across 5 V / GND sound', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT']), wire('3', ['v', 'OUT'], ['b', '+']), wire('4', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
  });
  it('a piezo with both pins on ground (0 V) never reads active, even with an unrelated PWM pin on a resistor to ground', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND']), wire('3', ['b', '+'], ['g', 'GND']), wire('4', ['b', '-'], ['g', 'GND'])]);
    const s = frames(p, rep({ 'uno:D9': pwm(0.5) }, 5));
    expect(s.voltage).toBeLessThan(0.01);
    expect(s.active).toBe(false);
  });
  it('PWM through 10 Mohm into the piezo still reads active (accepted: the DC-open piezo passes the swing; the 5.5 nF load is not in the ratio)', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1e7 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r', 'A']), wire('2', ['r', 'B'], ['b', '+']), wire('3', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
  });
  it('pull-up divider: D9 PWM -> 1k -> piezo+, 330 ohm piezo+ to the fixed 5 V rail: the PWM-driven swing is 5 V x 330/1330 = 1.24 V, under 1.5 V, silent (the 5 V bias is not swing)', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r1', kind: 'resistor', props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', props: { resistance: 330 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r1', 'A']), wire('2', ['r1', 'B'], ['b', '+']), wire('3', ['r1', 'B'], ['r2', 'A']), wire('4', ['r2', 'B'], ['v', 'OUT']), wire('5', ['b', '-'], ['g', 'GND'])]);
    const s = frames(p, rep({ 'uno:D9': pwm(0.5) }, 5));
    expect(s.voltage).toBeGreaterThan(3.5);
    expect(s.active).toBe(false);
  });
  it('pull-up divider with a weaker pull-up (1k to the PWM pin, 10k to 5 V): the swing is 5 x 10/11 = 4.5 V, sounds', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r1', kind: 'resistor', props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', props: { resistance: 10000 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r1', 'A']), wire('2', ['r1', 'B'], ['b', '+']), wire('3', ['r1', 'B'], ['r2', 'A']), wire('4', ['r2', 'B'], ['v', 'OUT']), wire('5', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
  });
  it('the same PWM pin reaches both terminals through equal 1k / 10k dividers: equal gains cancel (differential 0), silent', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'r1', kind: 'resistor', props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', props: { resistance: 1000 } }, { id: 'r3', kind: 'resistor', props: { resistance: 10000 } }, { id: 'r4', kind: 'resistor', props: { resistance: 10000 } }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['r1', 'A']), wire('2', ['r1', 'B'], ['b', '+']), wire('3', ['b', '+'], ['r3', 'A']), wire('4', ['r3', 'B'], ['g', 'GND']),
        wire('5', ['uno', 'D9'], ['r2', 'A']), wire('6', ['r2', 'B'], ['b', '-']), wire('7', ['b', '-'], ['r4', 'A']), wire('8', ['r4', 'B'], ['g', 'GND'])]);
    const s = frames(p, rep({ 'uno:D9': pwm(0.5) }, 5));
    expect(s.voltage).toBeLessThan(0.01);
    expect(s.active).toBe(false);
  });
  it('stopping the tone (noTone: output low) silences it after the hold time', () => {
    const mem = createSpiceMemory();
    expect(frames(direct(), rep({ 'uno:D9': pwm(0.5) }, 5), mem).active).toBe(true);
    expect(frames(direct(), rep({ 'uno:D9': level(false) }, 20), mem).active).toBe(false);
  });
  it('the active (self-oscillating) buzzer is unchanged: steady 5 V sounds', () => {
    expect(frames(direct('buzzer-active'), rep({ 'uno:D9': level(true) }, 5)).active).toBe(true);
  });
});
