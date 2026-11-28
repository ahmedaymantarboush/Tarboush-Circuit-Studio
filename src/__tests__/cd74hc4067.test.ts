// CD74HC4067 16-channel analog mux/demux (TI SCHS209D): S0..S3 pick one of I0..I15 for COMMON (the catalog's SIG pin), E high opens every switch,
// RON 70 ohm typ at VCC 4.5 V and 60 ohm typ at 6 V (VIS at VCC or GND), supply 2 to 6 V, VIH min / VIL max 1.5/0.5 V at 2 V, 3.15/1.35 V at 4.5 V, 4.2/1.8 V at 6 V.
import { describe, expect, it } from 'vitest';
import { solveCircuitElectricalNetwork, createSpiceMemory, type McuRuntimePinMap } from '../simulation/spiceSolver';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { wire } from './golden/harness';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
type W = ReturnType<typeof wire>;
const hi = { mode: 'output', digitalHigh: true, pwmDuty: 0 } as const;
const lo = { mode: 'output', digitalHigh: false, pwmDuty: 0 } as const;
const project = (components: object[], wires: W[]) =>
  ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'mux', boards: [uno], fileGroups: { g: [] }, activeBoardId: 'uno', components: components.map((c) => ({ ...c, x: 0, y: 0 })), wires }) as unknown as TcsProject;
const run = (p: TcsProject, drives: McuRuntimePinMap, opts = {}) => solveCircuitElectricalNetwork(p, drives, createSpiceMemory(), 0.02, [], [], opts) as any;

/** Mux at `vcc`, S0..S3 from board pins D2..D5, channel k fed from its own source of (0.2 k + 0.1) V, COMMON loaded by `loadOhm` to GND. */
function fed(vcc: number, loadOhm = 1000, extra: W[] = [], skipSupply = false) {
  const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: vcc } }, { id: 'm', kind: 'cd74hc4067' }, { id: 'rl', kind: 'resistor', props: { resistance: loadOhm } }];
  const wires: W[] = [wire('g1', ['g', 'GND'], ['m', 'GND']), wire('l1', ['m', 'SIG'], ['rl', 'A']), wire('l2', ['rl', 'B'], ['g', 'GND']),
    ...[0, 1, 2, 3].map((b) => wire(`s${b}`, ['uno', `D${2 + b}`], ['m', `S${b}`])), ...extra];
  if (!skipSupply) wires.push(wire('v1', ['v', 'OUT'], ['m', 'VCC']));
  for (let k = 0; k < 16; k++) {
    comps.push({ id: `c${k}`, kind: 'power-5v', props: { voltage: 0.2 * k + 0.1 } });
    wires.push(wire(`i${k}`, [`c${k}`, 'OUT'], ['m', `I${k}`]));
  }
  return project(comps, wires);
}
const sel = (k: number): McuRuntimePinMap => Object.fromEntries([0, 1, 2, 3].map((b) => [`uno:D${2 + b}`, (k >> b) & 1 ? hi : lo]));
const vin = (k: number) => 0.2 * k + 0.1;

describe('CD74HC4067 connects COMMON to the selected channel', () => {
  it('every address 0 to 15 puts that channel on COMMON through RON (70 ohm at 4.5 V into a 1 kohm load), the truth table of the sheet', () => {
    for (let k = 0; k < 16; k++) {
      const t = run(fed(4.5), sel(k));
      expect(t.nodeVoltages['m:SIG'], `channel ${k}`).toBeCloseTo((vin(k) * 1000) / 1070, 2);
    }
  });
  it('RON follows the supply: 70 ohm at 4.5 V and 60 ohm at 6 V (sheet typ), linear between', () => {
    expect(run(fed(6), sel(15)).nodeVoltages['m:SIG']).toBeCloseTo((vin(15) * 1000) / 1060, 2);
    expect(run(fed(5.25), sel(15)).nodeVoltages['m:SIG']).toBeCloseTo((vin(15) * 1000) / 1065, 2);
  });
  it('E high opens every switch: COMMON floats to its load and no channel shows through', () => {
    const t = run(fed(4.5, 1000, [wire('e', ['v', 'OUT'], ['m', 'E'])]), sel(7));
    expect(t.nodeVoltages['m:SIG']).toBeLessThan(0.01);
  });
  it('E low (wired to GND) keeps the selected channel on', () => {
    const t = run(fed(4.5, 1000, [wire('e', ['g', 'GND'], ['m', 'E'])]), sel(7));
    expect(t.nodeVoltages['m:SIG']).toBeCloseTo((vin(7) * 1000) / 1070, 2);
  });
  it('the switch is bidirectional: COMMON as the source feeds only the selected channel pin', () => {
    const comps: object[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 's', kind: 'power-5v', props: { voltage: 3 } }, { id: 'm', kind: 'cd74hc4067' },
      ...[0, 1, 2, 3, 4, 5].map((k) => ({ id: `r${k}`, kind: 'resistor', props: { resistance: 1000 } }))];
    const wires: W[] = [wire('g1', ['g', 'GND'], ['m', 'GND']), wire('v1', ['v', 'OUT'], ['m', 'VCC']), wire('s1', ['s', 'OUT'], ['m', 'SIG']),
      ...[0, 1, 2, 3].map((b) => wire(`s${b}`, ['uno', `D${2 + b}`], ['m', `S${b}`])),
      ...[0, 1, 2, 3, 4, 5].flatMap((k) => [wire(`a${k}`, ['m', `I${k}`], [`r${k}`, 'A']), wire(`b${k}`, [`r${k}`, 'B'], ['g', 'GND'])])];
    const t = run(project(comps, wires), sel(4));
    const ron = 70 - (10 * (5 - 4.5)) / 1.5;
    expect(t.nodeVoltages['m:I4']).toBeCloseTo((3 * 1000) / (1000 + ron), 2);
    for (const k of [0, 1, 2, 3, 5]) expect(t.nodeVoltages[`m:I${k}`], `I${k} not selected`).toBeLessThan(0.01);
  });
});

describe('CD74HC4067 supply and select levels', () => {
  it('no VCC: every switch is open', () => {
    expect(run(fed(4.5, 1000, [], true), sel(3)).nodeVoltages['m:SIG']).toBeLessThan(0.01);
  });
  it('below 2 V and above 6 V (sheet supply range) the switches are open', () => {
    expect(run(fed(1.5), sel(3)).nodeVoltages['m:SIG']).toBeLessThan(0.01);
    expect(run(fed(7), sel(3)).nodeVoltages['m:SIG']).toBeLessThan(0.01);
  });
  it('select input thresholds at VCC 4.5 V: 3.0 V on S0 reads low (VIH min 3.15 V), 3.3 V reads high', () => {
    const base = (v: number) => {
      const p = fed(4.5);
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'S0'));
      (p.components as any[]).push({ id: 'sv', kind: 'power-5v', props: { voltage: v }, x: 0, y: 0 });
      p.wires.push(wire('s0x', ['sv', 'OUT'], ['m', 'S0']) as never);
      return p;
    };
    expect(run(base(3.0), { ...sel(0) }).nodeVoltages['m:SIG']).toBeCloseTo((vin(0) * 1000) / 1070, 2);
    expect(run(base(3.3), { ...sel(0) }).nodeVoltages['m:SIG']).toBeCloseTo((vin(1) * 1000) / 1070, 2);
  });
  it('select thresholds move with the supply: 4.0 V on S0 is low at 6 V (VIH min 4.2 V) and high at 4.5 V', () => {
    const base = (vcc: number) => {
      const p = fed(vcc);
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'S0'));
      (p.components as any[]).push({ id: 'sv', kind: 'power-5v', props: { voltage: 4.0 }, x: 0, y: 0 });
      p.wires.push(wire('s0x', ['sv', 'OUT'], ['m', 'S0']) as never);
      return p;
    };
    expect(run(base(6), sel(0)).nodeVoltages['m:SIG']).toBeCloseTo((vin(0) * 1000) / 1060, 2);
    expect(run(base(4.5), sel(0)).nodeVoltages['m:SIG']).toBeCloseTo((vin(1) * 1000) / 1070, 2);
  });
  it('at VCC 2 V (lowest supply) the switch works: S0 at 1.6 V (above VIH min 1.5 V) is high, 1.45 V is not', () => {
    const base = (v: number) => {
      const p = fed(2);
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'S0'));
      (p.components as any[]).push({ id: 'sv', kind: 'power-5v', props: { voltage: v }, x: 0, y: 0 });
      p.wires.push(wire('s0x', ['sv', 'OUT'], ['m', 'S0']) as never);
      return p;
    };
    expect(run(base(1.6), sel(0)).nodeVoltages['m:SIG']).toBeCloseTo((vin(1) * 1000) / 1070, 1);
    expect(run(base(1.45), sel(0)).nodeVoltages['m:SIG']).toBeCloseTo((vin(0) * 1000) / 1070, 1);
  });
  it('between VIL and VIH the last level holds: S0 goes high at 5 V, stays high at 2.5 V (4.5 V supply), and goes low only below VIL max 1.35 V', () => {
    const mem = createSpiceMemory();
    const at = (v: number) => {
      const p = fed(4.5);
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'S0'));
      (p.components as any[]).push({ id: 'sv', kind: 'power-5v', props: { voltage: v }, x: 0, y: 0 });
      p.wires.push(wire('s0x', ['sv', 'OUT'], ['m', 'S0']) as never);
      return (solveCircuitElectricalNetwork(p, sel(0), mem, 0.02, [], []) as any).nodeVoltages['m:SIG'] as number;
    };
    const ch = (k: number) => (vin(k) * 1000) / 1070;
    expect(at(0.5)).toBeCloseTo(ch(0), 2);
    expect(at(2.5)).toBeCloseTo(ch(0), 2); // band, was low
    expect(at(5)).toBeCloseTo(ch(1), 2);
    expect(at(2.5)).toBeCloseTo(ch(1), 2); // band, was high
    expect(at(1.0)).toBeCloseTo(ch(0), 2);
  });
  // S0 driven from a source of `v` volts after an initial level, supply `vcc`: SIG voltage per step. Channel 0 = low, channel 1 = high.
  const bandTest = (vcc: number, ron: number, steps: Array<[number, 0 | 1]>) => {
    const mem = createSpiceMemory();
    for (const [v, want] of steps) {
      const p = fed(vcc);
      p.wires = p.wires.filter((w) => !(w.to.pinId === 'S0'));
      (p.components as any[]).push({ id: 'sv', kind: 'power-5v', props: { voltage: v }, x: 0, y: 0 });
      p.wires.push(wire('s0x', ['sv', 'OUT'], ['m', 'S0']) as never);
      const got = (solveCircuitElectricalNetwork(p, sel(0), mem, 0.02, [], []) as any).nodeVoltages['m:SIG'] as number;
      expect(got, `S0 ${v} V at VCC ${vcc} V`).toBeCloseTo((vin(want) * 1000) / (1000 + ron), 2);
    }
  };
  it('VIL max at 6 V is 1.8 V: high at 5 V, holds at 2.0 V, low at 1.5 V', () => bandTest(6, 60, [[0.2, 0], [5, 1], [2.0, 1], [1.5, 0]]));
  it('VIL max at 2 V is 0.5 V: high at 1.6 V, holds at 1.0 V, low at 0.4 V', () => bandTest(2, 70, [[0, 0], [1.6, 1], [1.0, 1], [0.4, 0]]));
  it('select levels are judged against the GND pin, not circuit ground: with GND at 1 V and VCC 6 V a 5 V pin is 4 V above GND and selects channel 1; with GND at 3 V and VCC 6 V it is 2 V above GND (under VIH) and does not', () => {
    const lifted = (gnd: number) => {
      const p = fed(6);
      p.wires = p.wires.filter((w) => !(w.from.nodeId === 'g' && w.to.pinId === 'GND'));
      (p.components as any[]).push({ id: 'gv', kind: 'power-5v', props: { voltage: gnd }, x: 0, y: 0 });
      p.wires.push(wire('gl', ['gv', 'OUT'], ['m', 'GND']) as never);
      const d: McuRuntimePinMap = { ...sel(0), 'uno:D2': hi };
      return (run(p, d) as any).nodeVoltages['m:SIG'] as number;
    };
    expect(lifted(1)).toBeCloseTo((vin(1) * 1000) / 1070, 2);
    expect(lifted(3)).toBeCloseTo((vin(0) * 1000) / 1070, 2);
  });
  it('an unwired select line reads low: with only S1 driven high channel 2 is chosen', () => {
    const p = fed(4.5);
    p.wires = p.wires.filter((w) => w.to.pinId !== 'S0' && w.to.pinId !== 'S2' && w.to.pinId !== 'S3');
    expect(run(p, { 'uno:D3': hi }).nodeVoltages['m:SIG']).toBeCloseTo((vin(2) * 1000) / 1070, 2);
  });
});

describe('CD74HC4067 catalog part', () => {
  const part = COMPONENT_CATALOG.find((c) => c.kind === 'cd74hc4067')!;
  it('has the sheet pins: COMMON (SIG, kept so saved wires still land), I0 to I15, S0 to S3, E, VCC, GND', () => {
    const ids = part.pins.map((p) => p.id);
    expect(ids.slice().sort()).toEqual(['E', 'GND', 'SIG', 'S0', 'S1', 'S2', 'S3', 'VCC', ...Array.from({ length: 16 }, (_, i) => `I${i}`)].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('the 16 channel pins sit on one side in order, no two pins on the same spot, and all fit inside the part', () => {
    const chs = part.pins.filter((p) => /^I\d+$/.test(p.id)).sort((a, b) => a.offset - b.offset).map((p) => p.id);
    expect(chs).toEqual(Array.from({ length: 16 }, (_, i) => `I${i}`));
    const spots = part.pins.map((p) => `${p.side}:${p.offset}`);
    expect(new Set(spots).size).toBe(spots.length);
    for (const p of part.pins) expect(p.offset).toBeLessThanOrEqual(part.height);
  });
  it('a project saved with the old part (SIG, S0 to S3, VCC, GND wired) still resolves every wire to a pin', () => {
    for (const id of ['SIG', 'S0', 'S1', 'S2', 'S3', 'VCC', 'GND']) expect(part.pins.some((p) => p.id === id), id).toBe(true);
  });
});
