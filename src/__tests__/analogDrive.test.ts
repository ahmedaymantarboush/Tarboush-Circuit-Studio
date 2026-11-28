// Generic analog drive hook: an I2C part (or any component) can drive one of its own pins with a voltage source measured from a reference pin of the same
// part (optionally behind a series resistance), or load the pin with a resistor to that reference pin. No entry for a pin means Hi-Z.
// Every expected voltage is closed-form arithmetic worked by hand in the comment next to it.
import { describe, expect, it } from 'vitest';
import { circuit, near, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork, type McuRuntimePinMap } from '../simulation/spiceSolver';

const solve = (p: ReturnType<typeof circuit>, drives: McuRuntimePinMap) => solveCircuitElectricalNetwork(p, drives, createSpiceMemory(), 0.02, [], []).nodeVoltages;
const GND = { id: 'g', kind: 'power-gnd' };
const P = { id: 'd', kind: 'mcp4725' }; // pins VCC, GND, SCL, SDA, OUT
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });
const grounded = [wire('g1', ['d', 'GND'], ['g', 'GND'])];

describe('analog drive: ideal source', () => {
  it('1.234 V from the part ground into 10k reads 1.234 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e4)], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1.234, refPin: 'GND' } });
    expect(near(v['d:OUT'], 1.234, 0.001, 0.001)).toBe(true);
  });
  it('0 V is a valid level (not mistaken for no drive): a 5 V pull-up through 1k is held at 0 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 0, refPin: 'GND' } });
    expect(near(v['d:OUT'], 0, 0, 0.001)).toBe(true);
  });
  it('the level is measured from the reference pin: part GND at 2 V, +1.234 V reads 3.234 V (10k to ground)', () => {
    const v = solve(circuit([P, GND, R('r', 1e4), { id: 'v', kind: 'power-5v', props: { voltage: 2 } }], [wire('g1', ['d', 'GND'], ['v', 'OUT']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1.234, refPin: 'GND' } });
    expect(near(v['d:OUT'], 3.234, 0.001, 0.001)).toBe(true);
  });
  it('without refPin the level is measured from ground (part GND at 2 V, 1.234 V reads 1.234 V)', () => {
    const v = solve(circuit([P, GND, R('r', 1e4), { id: 'v', kind: 'power-5v', props: { voltage: 2 } }], [wire('g1', ['d', 'GND'], ['v', 'OUT']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1.234 } });
    expect(near(v['d:OUT'], 1.234, 0.001, 0.001)).toBe(true);
  });
});

describe('analog drive: series resistance', () => {
  it('2 V behind 1k into a 1k load: 2 x 1k / (1k + 1k) = 1.0 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3)], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 2, refPin: 'GND', seriesOhm: 1e3 } });
    expect(near(v['d:OUT'], 1.0, 0.001, 0.001)).toBe(true);
  });
  it('with the part ground at 2 V: 1 V behind 1k (3 V absolute) into 1k to ground: 3 / 2 = 1.5 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 2 } }], [wire('g1', ['d', 'GND'], ['v', 'OUT']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND', seriesOhm: 1e3 } });
    expect(near(v['d:OUT'], 1.5, 0.001, 0.001)).toBe(true);
  });
  it('the reference pin may float: ref pin fed by 5 V and ground through 1k each, 1 V behind 1k into 1k to ground. KCL: 3 Vr - Vo = 4 and Vr + 1 - Vo = Vo give Vo = 1.4 V, Vr = 1.8 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3), R('ra', 1e3), R('rb', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }],
      [wire('g1', ['d', 'GND'], ['ra', 'A']), wire('g2', ['ra', 'B'], ['v', 'OUT']), wire('g3', ['d', 'GND'], ['rb', 'A']), wire('g4', ['rb', 'B'], ['g', 'GND']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND', seriesOhm: 1e3 } });
    expect(near(v['d:OUT'], 1.4, 0.001, 0.001)).toBe(true);
    expect(near(v['d:GND'], 1.8, 0.001, 0.001)).toBe(true);
  });
  it('with no load the pin reads the source voltage (no current, no drop)', () => {
    const v = solve(circuit([P, GND], [...grounded]), { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 2, refPin: 'GND', seriesOhm: 1e3 } });
    expect(near(v['d:OUT'], 2, 0.001, 0.001)).toBe(true);
  });
});

describe('analog drive: load and Hi-Z', () => {
  it('a 1k load to the reference pin with 5 V fed through 1k reads 2.5 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]),
      { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 1e3, refPin: 'GND' } });
    expect(near(v['d:OUT'], 2.5, 0.001, 0.001)).toBe(true);
  });
  it('the load follows the reference pin: part GND at 2 V gives 2 + (5 - 2) / 2 = 3.5 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'w', kind: 'power-5v', props: { voltage: 2 } }],
      [wire('g1', ['d', 'GND'], ['w', 'OUT']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]),
      { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 1e3, refPin: 'GND' } });
    expect(near(v['d:OUT'], 3.5, 0.001, 0.001)).toBe(true);
  });
  it('no entry is Hi-Z: the same 5 V through 1k reads 5 V', () => {
    const v = solve(circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]), {});
    expect(near(v['d:OUT'], 5, 0.001, 0.001)).toBe(true);
  });
});

describe('analog drive: bad entries are ignored', () => {
  const base = () => circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]);
  it('dac without a voltage, load without a resistance, a pin the part does not have, and a missing refPin pin change nothing', () => {
    for (const drv of [
      { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0 } },
      { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0 } },
      { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 0, refPin: 'GND' } },
      { 'd:NOPE': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND' } },
      { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 1e3, refPin: 'NOPE' } },
    ] as McuRuntimePinMap[]) expect(near(solve(base(), drv)['d:OUT'], 5, 0.001, 0.001)).toBe(true);
  });
  it('a drive whose reference pin is the driven pin itself changes nothing (series and load)', () => {
    for (const drv of [{ mode: 'dac', dacVoltage: 1, seriesOhm: 1e3 }, { mode: 'load', loadOhms: 1e3 }]) expect(near(solve(base(), { 'd:OUT': { digitalHigh: false, pwmDuty: 0, refPin: 'OUT', ...drv } as never })['d:OUT'], 5, 0.001, 0.001)).toBe(true);
  });
  it('a NaN or infinite voltage is ignored', () => {
    for (const x of [NaN, Infinity]) expect(near(solve(base(), { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: x, refPin: 'GND' } })['d:OUT'], 5, 0.001, 0.001)).toBe(true);
  });
  it('a negative or non-finite series resistance is an ideal source', () => {
    for (const s of [-5, NaN, 0]) {
      const v = solve(circuit([P, GND, R('r', 1e3)], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]),
        { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 2, refPin: 'GND', seriesOhm: s } });
      expect(near(v['d:OUT'], 2, 0.001, 0.001)).toBe(true);
    }
  });
});
