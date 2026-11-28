// Generic analog drive hook: an I2C part (or any component) can drive one of its own pins with a voltage source measured from a reference pin of the same
// part (optionally behind a series resistance), or load the pin with a resistor to that reference pin. No entry for a pin means Hi-Z.
// Every expected voltage is closed-form arithmetic worked by hand in the comment next to it.
import { describe, expect, it } from 'vitest';
import { circuit, near, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork, type McuRuntimePinMap } from '../simulation/spiceSolver';

const solveTel = (p: ReturnType<typeof circuit>, drives: McuRuntimePinMap) => solveCircuitElectricalNetwork(p, drives, createSpiceMemory(), 0.02, [], []);
const solve = (p: ReturnType<typeof circuit>, drives: McuRuntimePinMap) => solveTel(p, drives).nodeVoltages;
const faultTitles = (p: ReturnType<typeof circuit>, drives: McuRuntimePinMap) => solveTel(p, drives).faults.map((f) => f.title);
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

describe('analog drive: same-net terminals', () => {
  const dac = (extra: object = {}) => ({ mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND', ...extra }) as never;
  it('OUT wired to the part GND pin: a source, a source behind a resistor and a load are all ignored, nothing explodes (5 V through 1k stays 5 V; with no load the net is 0 V)', () => {
    for (const drv of [dac(), dac({ seriesOhm: 1e3 }), { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 1e3, refPin: 'GND' } as never]) {
      const loaded = circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [wire('g1', ['d', 'GND'], ['d', 'OUT']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]);
      expect(near(solve(loaded, { 'd:OUT': drv })['d:OUT'], 5, 0.001, 0.001)).toBe(true);
      const bare = circuit([P, GND], [wire('g1', ['d', 'GND'], ['d', 'OUT']), wire('g2', ['d', 'GND'], ['g', 'GND'])]);
      expect(near(solve(bare, { 'd:OUT': drv })['d:OUT'], 0, 0, 0.001)).toBe(true);
    }
  });
  it('a bare part with OUT and GND on one floating net returns a finite voltage', () => {
    const v = solve(circuit([P], [wire('g1', ['d', 'GND'], ['d', 'OUT'])]), { 'd:OUT': dac() });
    expect(Math.abs(v['d:OUT'] ?? 0)).toBeLessThan(1e3);
  });
});

describe('analog drive: relative sources against ground and other sources', () => {
  it('OUT wired to ground with a floating reference: +1 V source puts the reference at -1 V, no short fault, and the 1k to 5 V carries 6 mA', () => {
    const p = circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [wire('o', ['d', 'OUT'], ['g', 'GND']), wire('1', ['d', 'GND'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]);
    const drv = { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND' } } as McuRuntimePinMap;
    expect(near(solve(p, drv)['d:GND'], -1, 0.001, 0.001)).toBe(true);
    expect(faultTitles(p, drv).filter((x) => /Short|Contention/.test(x))).toEqual([]);
  });
  it('a consistent relative source between two ideal supplies (OUT on 5 V, ref on 2 V, DAC +3 V) raises no contention and leaves both nets alone', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'w', kind: 'power-5v', props: { voltage: 2 } }, R('r', 1e3)],
      [wire('o', ['d', 'OUT'], ['v', 'OUT']), wire('1', ['d', 'GND'], ['w', 'OUT']), wire('2', ['r', 'A'], ['d', 'OUT']), wire('3', ['r', 'B'], ['g', 'GND'])]);
    const drv = { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 3, refPin: 'GND' } } as McuRuntimePinMap;
    const v = solve(p, drv);
    expect(near(v['d:OUT'], 5, 0.001, 0.001)).toBe(true);
    expect(near(v['d:GND'], 2, 0.001, 0.001)).toBe(true);
    expect(faultTitles(p, drv).filter((x) => /Short|Contention/.test(x))).toEqual([]);
  });
  it('a contradictory relative source (OUT on 5 V, ref on 2 V, DAC +1 V) is reported rather than hidden', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'w', kind: 'power-5v', props: { voltage: 2 } }],
      [wire('o', ['d', 'OUT'], ['v', 'OUT']), wire('1', ['d', 'GND'], ['w', 'OUT'])]);
    const drv = { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND' } } as McuRuntimePinMap;
    expect(faultTitles(p, drv).length).toBeGreaterThan(0);
  });
  it('the source current returns through the reference pin: ref 1k to ground, 1 V source into 1k to ground: Vo - Vr = 1, Vo / 1k = -Vr / 1k so Vo = 0.5 V, Vr = -0.5 V', () => {
    const p = circuit([P, GND, R('r', 1e3), R('q', 1e3)], [wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND']), wire('3', ['d', 'GND'], ['q', 'A']), wire('4', ['q', 'B'], ['g', 'GND'])]);
    const v = solve(p, { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND' } });
    expect(near(v['d:OUT'], 0.5, 0.001, 0.001)).toBe(true);
    expect(near(v['d:GND'], -0.5, 0.001, 0.001)).toBe(true);
  });
});

describe('analog drive: remaining shapes', () => {
  const base = () => circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]);
  it('a load with no refPin is ignored (a load needs a reference pin)', () => {
    expect(near(solve(base(), { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 1e3 } } as McuRuntimePinMap)['d:OUT'], 5, 0.001, 0.001)).toBe(true);
  });
  it('seriesOhm = Infinity is an ideal source (not an open circuit): 2 V into the 5 V pull-up through 1k holds 2 V', () => {
    expect(near(solve(base(), { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 2, refPin: 'GND', seriesOhm: Infinity } } as McuRuntimePinMap)['d:OUT'], 2, 0.001, 0.001)).toBe(true);
  });
  it('a relative source whose reference is held at ground by the net: 1 V between OUT on 5 V and ref on ground contradicts (4 V apart) and is reported', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [wire('o', ['d', 'OUT'], ['v', 'OUT']), wire('1', ['d', 'GND'], ['g', 'GND'])]);
    expect(faultTitles(p, { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND' } } as McuRuntimePinMap).some((x) => /Contention/.test(x))).toBe(true);
  });
});

describe('analog drive: floating nets and parallel drives', () => {

  it('two identical drives on one net (two parts, both 1 V from ground) read 1 V and raise nothing', () => {
    const p = circuit([P, { id: 'e', kind: 'mcp4725' }, GND, R('r', 1e4)], [wire('g1', ['d', 'GND'], ['g', 'GND']), wire('g2', ['e', 'GND'], ['g', 'GND']), wire('o', ['d', 'OUT'], ['e', 'OUT']), wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]);
    const dr = (v: number) => ({ mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v, refPin: 'GND' }) as never;
    expect(near(solve(p, { 'd:OUT': dr(1), 'e:OUT': dr(1) })['d:OUT'], 1, 0.001, 0.001)).toBe(true);
    expect(faultTitles(p, { 'd:OUT': dr(1), 'e:OUT': dr(1) }).filter((x) => /Contention/.test(x))).toEqual([]);
    expect(faultTitles(p, { 'd:OUT': dr(1), 'e:OUT': dr(2) }).some((x) => /Contention/.test(x))).toBe(true);
  });
  it('a contradictory relative source leaves the supplies where the wires put them (OUT 5 V, ref 2 V)', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'w', kind: 'power-5v', props: { voltage: 2 } }], [wire('o', ['d', 'OUT'], ['v', 'OUT']), wire('1', ['d', 'GND'], ['w', 'OUT'])]);
    const v = solve(p, { 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1, refPin: 'GND' } });
    expect(near(v['d:OUT'], 5, 0.001, 0.001)).toBe(true);
    expect(near(v['d:GND'], 2, 0.001, 0.001)).toBe(true);
  });
});

describe('analog drive: reversed pairs, dynamic sources, DC links', () => {
  const dr = (v: number, extra: object = {}) => ({ mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v, refPin: 'GND', ...extra }) as never;
  // d.OUT = e.GND and e.OUT = d.GND, d.GND on ground: d commands V(a) - V(b) = v1 and e commands V(b) - V(a) = v2.
  const loop = () => circuit([P, { id: 'e', kind: 'mcp4725' }, GND], [wire('g1', ['d', 'GND'], ['g', 'GND']), wire('x', ['d', 'GND'], ['e', 'OUT']), wire('y', ['d', 'OUT'], ['e', 'GND'])]);
  it('reversed pair, both +1 V: needs Vout = +1 and Vout = -1, reported as contention', () => {
    expect(faultTitles(loop(), { 'd:OUT': dr(1), 'e:OUT': dr(1) }).some((x) => /Contention/.test(x))).toBe(true);
  });
  it('reversed pair, +1 V and -1 V: the same constraint, no fault, d.OUT reads +1 V', () => {
    const drv = { 'd:OUT': dr(1), 'e:OUT': dr(-1) };
    expect(faultTitles(loop(), drv).filter((x) => /Contention/.test(x))).toEqual([]);
    expect(near(solve(loop(), drv)['d:OUT'], 1, 0.001, 0.001)).toBe(true);
  });
  it('reversed pair, +1 V and -3 V (a 2 V disagreement) is reported', () => {
    expect(faultTitles(loop(), { 'd:OUT': dr(1), 'e:OUT': dr(-3) }).some((x) => /Contention/.test(x))).toBe(true);
  });
  it('ref on a 7805 output (6 V in gives 4 V out, not the nominal 5 V) and OUT on a fixed 5 V with +1 V: consistent, no contention, nets at 5 V and 4 V', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 6 } }, { id: 's', kind: 'power-5v', props: { voltage: 5 } }, { id: 'u', kind: 'reg-7805' }],
      [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['d', 'GND'], ['u', 'OUT']), wire('4', ['d', 'OUT'], ['s', 'OUT'])]);
    const v = solve(p, { 'd:OUT': dr(1) });
    expect(near(v['d:OUT'], 5, 0.002, 0.002)).toBe(true);
    expect(near(v['d:GND'], 4, 0.005, 0.005)).toBe(true);
    expect(faultTitles(p, { 'd:OUT': dr(1) }).filter((x) => /Contention/.test(x))).toEqual([]);
  });
  it('ref on a logic output that runs at its supply (CD4017 Q0 at 3.3 V, not the 5 V a fixed check would assume) and OUT on a fixed 3.3 V with 0 V: no contention', () => {
    const p = circuit([P, GND, { id: 's', kind: 'power-5v', props: { voltage: 3.3 } }, { id: 'c', kind: 'ic-cd4017' }],
      [wire('1', ['c', 'VDD'], ['s', 'OUT']), wire('2', ['c', 'VSS'], ['g', 'GND']), wire('3', ['d', 'GND'], ['c', 'Q0']), wire('4', ['d', 'OUT'], ['s', 'OUT'])]);
    const drv = { 'c:Q0': { mode: 'output', digitalHigh: true, pwmDuty: 0 }, 'd:OUT': dr(0) } as McuRuntimePinMap;
    expect(faultTitles(p, drv).filter((x) => /Contention/.test(x))).toEqual([]);
  });
  // A capacitor is DC-open: with its two pins driven from outside, A gets a DC path to B. c.A also hangs on a second capacitor to ground, so without a link it floats.
  const capCase = (bGround: boolean) => circuit([{ id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }, { id: 'c2', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }, GND],
    [wire('1', ['c', 'A'], ['c2', 'A']), wire('2', ['c2', 'B'], ['g', 'GND']), ...(bGround ? [wire('3', ['c', 'B'], ['g', 'GND'])] : [])]);
  const floats = (p: ReturnType<typeof circuit>, drv: McuRuntimePinMap) => solveTel(p, drv).faults.filter((f) => /Floating/.test(f.title)).map((f) => f.nodeIds.join(','));
  const dcDrives: Array<[string, object]> = [['source', { mode: 'dac', dacVoltage: 1 }], ['series source', { mode: 'dac', dacVoltage: 1, seriesOhm: 1e3 }], ['load', { mode: 'load', loadOhms: 1e3 }]];
  it('without a drive the capacitor-only net is reported floating (the topology works)', () => {
    expect(floats(capCase(true), {})).toContain('c,c2');
  });
  it('a source, a series source or a load from c.A to a grounded c.B gives it a DC path: not floating', () => {
    for (const [, d] of dcDrives) expect(floats(capCase(true), { 'c:A': { digitalHigh: false, pwmDuty: 0, refPin: 'B', ...d } as never })).toEqual([]);
  });
  it('the link only reaches as far as the reference: with c.B not grounded the net still floats (c and c2 together)', () => {
    for (const [, d] of dcDrives) expect(floats(capCase(false), { 'c:A': { digitalHigh: false, pwmDuty: 0, refPin: 'B', ...d } as never })).toContain('c,c2'); // c2 hangs on c.A: it floats with it
  });
});

describe('analog drive: same-net policy and who wins', () => {
  const dr = (v: number, extra: object = {}) => ({ mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v, refPin: 'GND', ...extra }) as never;
  const shorts = (p: ReturnType<typeof circuit>, drv: McuRuntimePinMap) => solveTel(p, drv).faults.filter((f) => /Short/.test(f.title)).length;
  it('same-net policy: +2 V on a pin wired to its own reference raises a critical short fault and the pin reads 0 V; 0.3 V, a load, and a series source stay silent', () => {
    const p = circuit([P, GND], [wire('a', ['d', 'GND'], ['d', 'OUT']), wire('b', ['d', 'GND'], ['g', 'GND'])]);
    expect(shorts(p, { 'd:OUT': dr(2) })).toBe(1);
    expect(near(solve(p, { 'd:OUT': dr(2) })['d:OUT'], 0, 0, 0.001)).toBe(true);
    expect(solveTel(p, { 'd:OUT': dr(2) }).faults.find((f) => /Short/.test(f.title))?.severity).toBe('critical');
    expect(shorts(p, { 'd:OUT': dr(0.3) })).toBe(0);
    expect(shorts(p, { 'd:OUT': dr(-0.5) })).toBe(1); // the check is on the magnitude: -0.5 V is as much of a short as +0.5 V
    expect(shorts(p, { 'd:OUT': dr(-0.3) })).toBe(0);
    expect(shorts(p, { 'd:OUT': dr(2000) })).toBe(0); // beyond the 1000 V bound the entry is ignored: no fault either
    expect(shorts(p, { 'd:OUT': dr(2, { seriesOhm: 1e3 }) })).toBe(0);
    expect(shorts(p, { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: 1e3, dacVoltage: 2, refPin: 'GND' } as never })).toBe(0);
  });
  it('a drive with no refPin on a pin wired to ground is the old ground short: critical fault, and 0.3 V stays silent', () => {
    const p = circuit([P, GND], [wire('a', ['d', 'OUT'], ['g', 'GND'])]);
    const nr = (v: number) => ({ 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v } }) as McuRuntimePinMap;
    expect(shorts(p, nr(2))).toBe(1);
    expect(shorts(p, nr(0.3))).toBe(0);
  });
  it('current outcome, pinned: a drive on the same net as a 7805 output loses silently (the regulator holds 5 V, no fault)', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 12 } }, { id: 'u', kind: 'reg-7805' }],
      [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('g1', ['d', 'GND'], ['g', 'GND']), wire('3', ['d', 'OUT'], ['u', 'OUT'])]);
    expect(near(solve(p, { 'd:OUT': dr(1) })['d:OUT'], 5, 0.002, 0.002)).toBe(true);
    expect(faultTitles(p, { 'd:OUT': dr(1) }).filter((x) => /Contention|Short/.test(x))).toEqual([]);
  });
  const t555 = () => circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'n', kind: 'ne555' }],
    [wire('1', ['n', 'VCC'], ['v', 'OUT']), wire('2', ['n', 'GND'], ['g', 'GND']), wire('3', ['n', 'TRIG'], ['g', 'GND']), wire('4', ['n', 'THRES'], ['g', 'GND']), wire('5', ['n', 'RESET'], ['v', 'OUT']), wire('g1', ['d', 'GND'], ['g', 'GND']), wire('o', ['d', 'OUT'], ['n', 'OUT'])]);
  it('current outcome, pinned: a drive on the same net as an NE555 output (TRIG low, output high) loses silently, no fault', () => {
    const v = solve(t555(), { 'd:OUT': dr(1) });
    expect(v['n:OUT']).toBeGreaterThan(3.5);
    expect(faultTitles(t555(), { 'd:OUT': dr(1) }).filter((x) => /Contention|Short/.test(x))).toEqual([]);
  });
  it('ref on an NE555 output that is high at run time (the static source is 0 V): OUT on a fixed 5 V with 0 V: no contention', () => {
    const p = circuit([P, GND, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'n', kind: 'ne555' }],
      [wire('1', ['n', 'VCC'], ['v', 'OUT']), wire('2', ['n', 'GND'], ['g', 'GND']), wire('3', ['n', 'TRIG'], ['g', 'GND']), wire('4', ['n', 'THRES'], ['g', 'GND']), wire('5', ['n', 'RESET'], ['v', 'OUT']), wire('r', ['d', 'GND'], ['n', 'OUT']), wire('o', ['d', 'OUT'], ['v', 'OUT'])]);
    expect(faultTitles(p, { 'd:OUT': dr(0) }).filter((x) => /Contention/.test(x))).toEqual([]);
  });
});

describe('analog drive: extreme values', () => {
  const base = () => circuit([P, GND, R('r', 1e3), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]);
  const d = (extra: object) => ({ 'd:OUT': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 2, refPin: 'GND', ...extra } }) as McuRuntimePinMap;
  it('a tiny series resistance is floored at 0.01 ohm like every resistor: 2 V behind Number.MIN_VALUE (and 1e-100, 1e-3) against 5 V behind 0.01 ohm meets in the middle: (2/0.01 + 5/0.01) / (2/0.01) = 3.5 V', () => {
    const stiff = () => circuit([P, GND, R('r', 0.01), { id: 'v', kind: 'power-5v', props: { voltage: 5 } }], [...grounded, wire('1', ['d', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['v', 'OUT'])]);
    for (const s of [Number.MIN_VALUE, 1e-100, 1e-3]) expect(near(solve(stiff(), d({ seriesOhm: s }))['d:OUT'], 3.5, 0.001, 0.001)).toBe(true);
  });
  it('a voltage beyond 1000 V (including 1e308 behind 1e-100) is ignored; 1000 V is accepted', () => {
    expect(near(solve(base(), d({ dacVoltage: 1e308, seriesOhm: 1e-100 }))['d:OUT'], 5, 0.001, 0.001)).toBe(true);
    expect(near(solve(base(), d({ dacVoltage: -1001 }))['d:OUT'], 5, 0.001, 0.001)).toBe(true);
    expect(near(solve(base(), d({ dacVoltage: 2000 }))['d:OUT'], 5, 0.001, 0.001)).toBe(true);
    expect(faultTitles(base(), d({ dacVoltage: 2000 }))).toEqual(faultTitles(base(), {}));
    expect(near(solve(base(), d({ dacVoltage: 1000 }))['d:OUT'], 1000, 0.001, 0.01)).toBe(true);
  });
  it('a huge series resistance is a nearly open source: 2 V behind 1e300 ohm leaves the pull-up at 5 V', () => {
    expect(near(solve(base(), d({ seriesOhm: 1e300 }))['d:OUT'], 5, 0.001, 0.001)).toBe(true);
  });
  it('a tiny load resistance is floored at 0.01 ohm like every resistor: 5 V through 1k into Number.MIN_VALUE ohm reads 5 x 0.01 / 1000.01 = 0.00005 V', () => {
    const v = solve(base(), { 'd:OUT': { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: Number.MIN_VALUE, refPin: 'GND' } } as McuRuntimePinMap);
    expect(near(v['d:OUT'], 0.00005, 0, 0.0005)).toBe(true);
  });
});
