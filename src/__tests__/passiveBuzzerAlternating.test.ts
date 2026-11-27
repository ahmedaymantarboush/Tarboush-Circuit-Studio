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
const faultsOf = (p: TcsProject, drives: McuRuntimePinMap[]) => { const mem = createSpiceMemory(); let t: any; for (const d of drives) t = solveCircuitElectricalNetwork(p, d, mem, 0.02, [], []); return t.faults as Array<{ id: string; severity: string }>; };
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
  const bjt = (rBase: number, rToGnd?: number) => project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: rBase } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' },
    ...(rToGnd ? [{ id: 'rg', kind: 'resistor', props: { resistance: rToGnd } }] : [])],
    [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['b', '+']), wire('5', ['b', '-'], ['q', 'C']),
      ...(rToGnd ? [wire('6', ['rb', 'B'], ['rg', 'A']), wire('7', ['rg', 'B'], ['g', 'GND'])] : [])]);
  it('transistor-driven piezo (the usual way): D9 PWM -> 1k -> 2N2222 base, piezo from 5 V to the collector, sounds; the same circuit on a steady level is silent', () => {
    expect(frames(bjt(1000), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
    expect(frames(bjt(1000), rep({ 'uno:D9': level(true) }, 30)).active).toBe(false);
  });
  it('a PWM that cannot turn the transistor on (base held down by 100 ohm against 10k) leaves the piezo silent', () => {
    expect(frames(bjt(10000, 100), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
  });
  it('a base biased on by a pull-up (10k to 5 V) with only a 0.45 V PWM swing (100k from the pin) does not toggle the transistor: silent', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: 100000 } }, { id: 'rp', kind: 'resistor', props: { resistance: 10000 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['rb', 'B'], ['rp', 'A']), wire('4', ['rp', 'B'], ['v', 'OUT']), wire('5', ['q', 'E'], ['g', 'GND']), wire('6', ['v', 'OUT'], ['b', '+']), wire('7', ['b', '-'], ['q', 'C'])]);
    const s = frames(p, rep({ 'uno:D9': pwm(0.5) }, 5));
    expect(s.voltage).toBeGreaterThan(1.5);
    expect(s.active).toBe(false);
  });
  it('a steady-driven transistor switch is silent even when an unrelated PWM pin exists (the control pin must be reached by the PWM)', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['b', '+']), wire('5', ['b', '-'], ['q', 'C']), wire('6', ['uno', 'D10'], ['rl', 'A']), wire('7', ['rl', 'B'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': level(true), 'uno:D10': pwm(0.5) }, 5)).active).toBe(false);
  });
  it.fails('KNOWN LIMIT (documented in the card): a piezo from the transistor collector node (pull-up load net) to GND toggles 0/5 V in reality but reads silent, no fault; flip to it() when the model follows it', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rl', 'A']), wire('5', ['rl', 'B'], ['q', 'C']), wire('6', ['q', 'C'], ['b', '+']), wire('7', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
  });
  it('a switched piezo whose on-state voltage is under 1.5 V (1.15 V from a 10k / 3k divider) stays silent', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'ra', kind: 'resistor', props: { resistance: 10000 } }, { id: 'rc', kind: 'resistor', props: { resistance: 3000 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['ra', 'A']), wire('5', ['ra', 'B'], ['b', '+']), wire('6', ['b', '+'], ['rc', 'A']), wire('7', ['rc', 'B'], ['g', 'GND']), wire('8', ['b', '-'], ['q', 'C'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
  });
  it('an ordinary PWM transistor load elsewhere does not make an unrelated steady piezo (5 V rail to GND) sound, and raises no switched-estimate fault', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rl', kind: 'resistor', props: { resistance: 330 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rl', 'A']), wire('5', ['rl', 'B'], ['q', 'C']), wire('6', ['v', 'OUT'], ['b', '+']), wire('7', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
    expect(faultsOf(p, rep({ 'uno:D9': pwm(0.5) }, 5)).some((f) => f.id.startsWith('buzzer-switched'))).toBe(false);
  });
  it('same with the piezo + held high by D10 instead of the 5 V rail: silent', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rl', kind: 'resistor', props: { resistance: 330 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rl', 'A']), wire('5', ['rl', 'B'], ['q', 'C']), wire('6', ['uno', 'D10'], ['b', '+']), wire('7', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5), 'uno:D10': level(true) }, 5)).active).toBe(false);
  });
  it('unrelated grounded BJT with the collector open (piezo across 5 V / GND): silent, no switched-estimate fault', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['b', '+']), wire('5', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
    expect(faultsOf(p, rep({ 'uno:D9': pwm(0.5) }, 5)).some((f) => f.id.startsWith('buzzer-switched'))).toBe(false);
  });
  it('unrelated grounded N-MOSFET (source on GND, drain on a separate load) with a PWM gate: an unrelated steady piezo stays silent', () => {
    const p = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rg', kind: 'resistor', props: { resistance: 100 } }, { id: 'rl', kind: 'resistor', props: { resistance: 330 } }, { id: 'q', kind: 'mosfet-irlz44n' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rg', 'A']), wire('2', ['rg', 'B'], ['q', 'G']), wire('3', ['q', 'S'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rl', 'A']), wire('5', ['rl', 'B'], ['q', 'D']), wire('6', ['v', 'OUT'], ['b', '+']), wire('7', ['b', '-'], ['g', 'GND'])]);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(false);
  });
  const pmos = () => project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rg', kind: 'resistor', props: { resistance: 100 } }, { id: 'rp', kind: 'resistor', props: { resistance: 100000 } }, { id: 'q', kind: 'mosfet-irf9540' }, { id: 'b', kind: 'buzzer-passive' }],
    [wire('1', ['uno', 'D9'], ['rg', 'A']), wire('2', ['rg', 'B'], ['q', 'G']), wire('3', ['rg', 'B'], ['rp', 'A']), wire('4', ['rp', 'B'], ['v', 'OUT']), wire('5', ['q', 'S'], ['v', 'OUT']), wire('6', ['q', 'D'], ['b', '+']), wire('7', ['b', '-'], ['g', 'GND'])]);
  it('P-channel high-side switch with the piezo wired the other way round (drain on piezo-, piezo+ on GND) sounds too', () => {
    const p = pmos(); p.wires = p.wires.map((x) => x.id === '6' ? wire('6', ['q', 'D'], ['b', '-']) : x.id === '7' ? wire('7', ['b', '+'], ['g', 'GND']) : x);
    expect(frames(p, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
  });
  it('P-channel high-side switch (IRF9540: source on 5 V, drain to piezo+, piezo- on GND, gate pulled up): PWM on the gate sounds; a steady low gate (always on) and a steady high gate (off) are silent', () => {
    expect(frames(pmos(), rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
    expect(frames(pmos(), rep({ 'uno:D9': level(false) }, 30)).active).toBe(false);
    expect(frames(pmos(), rep({ 'uno:D9': level(true) }, 30)).active).toBe(false);
  });
  it('transistor-driven piezo with a logic MOSFET (IRLZ44N) on a PWM gate sounds; steady gate is silent', () => {
    const m = project([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'rg', kind: 'resistor', props: { resistance: 100 } }, { id: 'q', kind: 'mosfet-irlz44n' }, { id: 'b', kind: 'buzzer-passive' }],
      [wire('1', ['uno', 'D9'], ['rg', 'A']), wire('2', ['rg', 'B'], ['q', 'G']), wire('3', ['q', 'S'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['b', '+']), wire('5', ['b', '-'], ['q', 'D'])]);
    expect(frames(m, rep({ 'uno:D9': pwm(0.5) }, 5)).active).toBe(true);
    expect(frames(m, rep({ 'uno:D9': level(true) }, 30)).active).toBe(false);
  });
  it('the switched case is an estimate and says so: an info fault names the piezo', () => {
    expect(faultsOf(bjt(1000), rep({ 'uno:D9': pwm(0.5) }, 5)).some((f) => f.id === 'buzzer-switched-estimate-b' && f.severity === 'info')).toBe(true);
    expect(faultsOf(bjt(1000), rep({ 'uno:D9': level(true) }, 5)).some((f) => f.id.startsWith('buzzer-switched'))).toBe(false);
  });
  it('a ladder of 60 resistors from the PWM pin to the piezo is above the 48-net solve cap: it reads silent LOUDLY (a warning fault names the piezo)', () => {
    const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'buzzer-passive' }];
    const ws: ReturnType<typeof wire>[] = [wire('s', ['uno', 'D9'], ['r0', 'A']), wire('e', ['r59', 'B'], ['b', '+']), wire('g', ['b', '-'], ['g', 'GND'])];
    for (let i = 0; i < 60; i++) { comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: 100 } }); if (i > 0) ws.push(wire(`l${i}`, [`r${i - 1}`, 'B'], [`r${i}`, 'A'])); }
    const f = faultsOf(project(comps, ws), rep({ 'uno:D9': pwm(0.5) }, 3));
    expect(f.some((x) => x.id === 'buzzer-swing-unsolved-b' && x.severity === 'warning')).toBe(true);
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
