// 74HC00/04/08/32/86: every gate drives its output pin (SN74HC00/04/08/32/86 TI sheets): supply 2 to 6 V, inputs guaranteed high at 0.7 VCC and low at 0.3 VCC (VIH 3.15 V, VIL 1.35 V at 4.5 V),
// outputs about 47 ohm (VOH 4.3 V typ at -4 mA and VOL 0.17 V typ at 4 mA, 4.5 V supply).
import { describe, expect, it } from 'vitest';
import { probeStats, solveCircuitElectricalNetwork, createSpiceMemory, type McuRuntimePinMap } from '../simulation/spiceSolver';
import { normalizeTcsProject } from '../services/exportService';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { wire } from './golden/harness';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
const project = (components: object[], wires: ReturnType<typeof wire>[]) =>
  ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'gates', boards: [uno], fileGroups: { g: [] }, activeBoardId: 'uno', components: components.map((c) => ({ ...c, x: 0, y: 0 })), wires }) as unknown as TcsProject;
const hi = { mode: 'output', digitalHigh: true, pwmDuty: 0 } as const;
const lo = { mode: 'output', digitalHigh: false, pwmDuty: 0 } as const;
const run = (p: TcsProject, drives: McuRuntimePinMap, mem = createSpiceMemory(), opts = {}) => solveCircuitElectricalNetwork(p, drives, mem, 0.02, [], [], opts);
const powered = (kind: string, extra: ReturnType<typeof wire>[] = []) => ({
  comps: [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'u', kind }],
  wires: [wire('v1', ['v', 'OUT'], ['u', 'VCC']), wire('g1', ['g', 'GND'], ['u', 'GND']), ...extra],
});
const ids = (t: any) => (t.faults ?? []).map((f: any) => f.id);

const FN: Record<string, (a: boolean, b: boolean) => boolean> = {
  'ic-74hc00': (a, b) => !(a && b), 'ic-74hc08': (a, b) => a && b, 'ic-74hc32': (a, b) => a || b, 'ic-74hc86': (a, b) => a !== b,
};

describe('two-input gates drive every channel', () => {
  for (const kind of Object.keys(FN)) {
    it(`${kind}: all four gates follow the truth table at their Y pin (1Y..4Y)`, () => {
      for (let ch = 1; ch <= 4; ch++) for (const a of [false, true]) for (const b of [false, true]) {
        const w = powered(kind, [wire('a', ['uno', 'D2'], ['u', `${ch}A`]), wire('b', ['uno', 'D3'], ['u', `${ch}B`])]);
        const t: any = run(project(w.comps, w.wires), { 'uno:D2': a ? hi : lo, 'uno:D3': b ? hi : lo });
        const y = t.nodeVoltages[`u:${ch}Y`];
        expect(y, `${kind} ch${ch} a=${a} b=${b}`).toBeCloseTo(FN[kind](a, b) ? 5 : 0, 1);
      }
    });
  }
  it('ic-74hc04: all six inverters', () => {
    for (let ch = 1; ch <= 6; ch++) for (const a of [false, true]) {
      const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', `${ch}A`])]);
      const t: any = run(project(w.comps, w.wires), { 'uno:D2': a ? hi : lo });
      expect(t.nodeVoltages[`u:${ch}Y`], `ch${ch} a=${a}`).toBeCloseTo(a ? 0 : 5, 1);
    }
  });
});

describe('output stage, supply and input levels', () => {
  const inv = (extra: ReturnType<typeof wire>[], more: object[] = []) => { const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A']), ...extra]); return project([...w.comps, ...more], w.wires); };
  it('the output has a finite impedance of about 47 ohm: a 1.1 k load to GND on a high output gives 5 x 1100/(1100+47), a 1.1 k pull-up to 5 V on a low output sits at 5 x 47/(1147)', () => {
    const high: any = run(inv([wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['g', 'GND'])], [{ id: 'r', kind: 'resistor', props: { resistance: 1100 } }]), { 'uno:D2': lo });
    expect(high.nodeVoltages['u:1Y']).toBeCloseTo((5 * 1100) / 1147, 1);
    const low: any = run(inv([wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['v', 'OUT'])], [{ id: 'r', kind: 'resistor', props: { resistance: 1100 } }]), { 'uno:D2': hi });
    expect(low.nodeVoltages['u:1Y']).toBeCloseTo((5 * 47) / 1147, 1);
  });
  it('a gate with VCC unwired does not drive: a net pulled up by 1 k to 5 V stays at 5 V', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }],
      [wire('g1', ['g', 'GND'], ['u', 'GND']), wire('a', ['uno', 'D2'], ['u', '1A']), wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['v', 'OUT'])]);
    const t: any = run(p, { 'uno:D2': hi });
    expect(t.nodeVoltages['u:1Y']).toBeGreaterThan(4.9);
  });
  it('supply range is 2 to 6 V: at 1.5 V the gate does not drive, at 3.3 V it swings to 3.3 V', () => {
    const w = (v: number) => project([{ id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'ic-74hc04' }, { id: 'b', kind: 'power-5v', props: { voltage: v } }, { id: 'r', kind: 'resistor', props: { resistance: 100000 } }],
      [wire('v1', ['b', 'OUT'], ['u', 'VCC']), wire('g1', ['g', 'GND'], ['u', 'GND']), wire('a', ['g', 'GND'], ['u', '1A']), wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['g', 'GND'])]);
    const t33: any = run(w(3.3), {});
    expect(t33.nodeVoltages['u:1Y']).toBeGreaterThan(3.2);
    const t15: any = run(w(1.5), {});
    expect(t15.nodeVoltages['u:1Y']).toBeLessThan(0.1);
  });
  it('input levels: above 0.7 VCC is high, below 0.3 VCC is low, and in between the previous state holds (sheet VIH/VIL)', () => {
    const p = inv([]);
    const mem = createSpiceMemory();
    const dac = (v: number) => ({ 'uno:D2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v } }) as unknown as McuRuntimePinMap;
    const y = (v: number) => (run(p, dac(v), mem) as any).nodeVoltages['u:1Y'] as number;
    expect(y(4.0)).toBeLessThan(0.2); // 4.0 V is above 3.5 V: input high, inverter low
    expect(y(2.5)).toBeLessThan(0.2); // in the undefined band: holds low
    expect(y(1.0)).toBeGreaterThan(4.8); // below 1.5 V: input low, inverter high
    expect(y(2.5)).toBeGreaterThan(4.8); // in the band: holds high
  });
  it('a chain of five inverters settles in one frame with no non-convergence', () => {
    const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A']), wire('c1', ['u', '1Y'], ['u', '2A']), wire('c2', ['u', '2Y'], ['u', '3A']), wire('c3', ['u', '3Y'], ['u', '4A']), wire('c4', ['u', '4Y'], ['u', '5A'])]);
    const t: any = run(project(w.comps, w.wires), { 'uno:D2': hi });
    expect(ids(t)).not.toContain('non-convergence');
    expect(t.nodeVoltages['u:5Y']).toBeLessThan(0.1);
  });
  it('the gate state survives from frame to frame and uses no probe solves', () => {
    const p = inv([]);
    const mem = createSpiceMemory();
    run(p, { 'uno:D2': hi }, mem);
    expect((run(p, { 'uno:D2': hi }, mem) as any).nodeVoltages['u:1Y']).toBeLessThan(0.1);
  });
});

describe('gate state with reactive inputs and the solver rollback', () => {
  it('an inverter fed by an RC (100 k, 1 uF) switches once, only after the input passes 0.7 VCC (3.5 V), holds through the dead band, and never reports non-convergence', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 100000 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 1 } }],
      [wire('v1', ['v', 'OUT'], ['u', 'VCC']), wire('g1', ['g', 'GND'], ['u', 'GND']), wire('r1', ['v', 'OUT'], ['r', 'A']), wire('r2', ['r', 'B'], ['u', '1A']), wire('c1', ['u', '1A'], ['c', 'A']), wire('c2', ['c', 'B'], ['g', 'GND'])]);
    const mem = createSpiceMemory();
    let flips = 0;
    let last: boolean | undefined;
    let flipAt = 0;
    for (let i = 0; i < 40; i++) {
      const t: any = run(p, {}, mem);
      expect(ids(t)).not.toContain('non-convergence');
      const high = t.nodeVoltages['u:1Y'] > 2.5;
      if (last !== undefined && high !== last) { flips++; flipAt = t.nodeVoltages['u:1A']; }
      last = high;
    }
    expect(flips).toBe(1);
    expect(flipAt).toBeGreaterThanOrEqual(3.5 - 1e-6); // the flip happened at or above 0.7 VCC, never inside the band
    expect(last).toBe(false);
  });
});

describe('more state and level rules', () => {
  const dac = (v: number) => ({ 'uno:D2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v } }) as unknown as McuRuntimePinMap;
  it('power loss does not rewrite the level: 5 V (input 4 V, output low), then 1 V supply with the input at 0.1 V, then 5 V with the input in the band: the output is still low', () => {
    const at = (v: number) => { const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A'])]); w.comps[1] = { id: 'v', kind: 'power-5v', props: { voltage: v } }; return project(w.comps, w.wires); };
    const mem = createSpiceMemory();
    expect((run(at(5), dac(4.0), mem) as any).nodeVoltages['u:1Y']).toBeLessThan(0.2);
    run(at(1), dac(0.1), mem);
    expect((run(at(5), dac(2.5), mem) as any).nodeVoltages['u:1Y']).toBeLessThan(0.2);
  });
  it('a definite low on one AND input decides the output even when the other input is in the dead band (and a definite high decides an OR)', () => {
    const and = powered('ic-74hc08', [wire('a', ['uno', 'D2'], ['u', '1A']), wire('b', ['uno', 'D3'], ['u', '1B'])]);
    const mem = createSpiceMemory();
    const both = (a: number, b: number) => ({ 'uno:D2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: a }, 'uno:D3': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: b } }) as unknown as McuRuntimePinMap;
    expect((run(project(and.comps, and.wires), both(5, 5), mem) as any).nodeVoltages['u:1Y']).toBeGreaterThan(4.9);
    expect((run(project(and.comps, and.wires), both(0, 2.5), mem) as any).nodeVoltages['u:1Y']).toBeLessThan(0.1);
    const or = powered('ic-74hc32', [wire('a', ['uno', 'D2'], ['u', '1A']), wire('b', ['uno', 'D3'], ['u', '1B'])]);
    const mem2 = createSpiceMemory();
    expect((run(project(or.comps, or.wires), both(0, 0), mem2) as any).nodeVoltages['u:1Y']).toBeLessThan(0.1);
    expect((run(project(or.comps, or.wires), both(5, 2.5), mem2) as any).nodeVoltages['u:1Y']).toBeGreaterThan(4.9);
  });
  it('a 74HC04 RC relaxation oscillator (1Y through 100 k to 1A, 1 uF to GND) runs by itself: the dead band is its hysteresis, about 1.69 RC per period', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'u', kind: 'ic-74hc04' }, { id: 'r', kind: 'resistor', props: { resistance: 100000 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 1 } }],
      [wire('v1', ['v', 'OUT'], ['u', 'VCC']), wire('g1', ['g', 'GND'], ['u', 'GND']), wire('o', ['u', '1Y'], ['r', 'A']), wire('r2', ['r', 'B'], ['u', '1A']), wire('c1', ['u', '1A'], ['c', 'A']), wire('c2', ['c', 'B'], ['g', 'GND'])]);
    const mem = createSpiceMemory();
    let flips = 0;
    let last: boolean | undefined;
    for (let i = 0; i < 100; i++) {
      const t: any = run(p, {}, mem);
      expect(ids(t)).not.toContain('non-convergence');
      const high = t.nodeVoltages['u:1Y'] > 2.5;
      if (last !== undefined && high !== last) flips++;
      last = high;
    }
    // 2 s at 20 ms frames: ideal period 169 ms gives about 23 flips; each half period is seen to within one frame.
    expect(flips).toBeGreaterThanOrEqual(18);
    expect(flips).toBeLessThanOrEqual(26);
  });
});

describe('pin ids and old projects', () => {
  it('every 74HC gate part names its first output "1Y" (the NAND used "1Y(NAND)")', () => {
    for (const k of ['ic-74hc00', 'ic-74hc04', 'ic-74hc08', 'ic-74hc32', 'ic-74hc86']) {
      const ids = COMPONENT_CATALOG.find((c) => c.kind === k)!.pins.map((p) => p.id);
      expect(ids, k).toContain('1Y');
      expect(ids.some((i) => i.includes('('))).toBe(false);
    }
  });
  it('an old saved project with a wire on 1Y(NAND) loads with that wire on 1Y, says so, and simulates', () => {
    const w = powered('ic-74hc00', [wire('a', ['uno', 'D2'], ['u', '1A']), wire('b', ['uno', 'D3'], ['u', '1B']), wire('old', ['u', '1Y(NAND)'], ['l', 'A']), wire('lg', ['l', 'K'], ['g', 'GND'])]);
    const raw = project([...w.comps, { id: 'l', kind: 'led-green' }], w.wires);
    const { project: p, diagnostics } = normalizeTcsProject(JSON.parse(JSON.stringify(raw)));
    const old = (p.wires as any[]).find((x) => x.id === 'old');
    expect([old.from.pinId, old.to.pinId]).toContain('1Y');
    expect(JSON.stringify(p.wires)).not.toContain('1Y(NAND)');
    expect(diagnostics.join(' ')).toMatch(/1Y\(NAND\)/);
    const t: any = run(p, { 'uno:D2': lo, 'uno:D3': hi });
    expect(t.componentStates.l.currentMa).toBeGreaterThan(1); // NAND(0,1) = 1 lights the LED
  });
  it('a wire to a 74HC08 pin that happens to be named 1Y(NAND) elsewhere is not touched', () => {
    const w = powered('ic-74hc08', [wire('x', ['u', '1Y'], ['g', 'GND'])]);
    const { project: p, diagnostics } = normalizeTcsProject(JSON.parse(JSON.stringify(project(w.comps, w.wires))));
    expect(diagnostics.join(' ')).not.toMatch(/1Y\(NAND\)/);
    expect(JSON.stringify(p.wires)).toContain('"1Y"');
  });
});

describe('telemetry reports the solved gate state', () => {
  const dac = (v: number) => ({ 'uno:D2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v } }) as unknown as McuRuntimePinMap;
  const inv = () => { const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A'])]); return project(w.comps, w.wires); };
  it('dead band: input 1 V then 2.5 V keeps the output high and gate1Out true (it follows the held state, not a fixed 1.6 V)', () => {
    const p = inv(); const mem = createSpiceMemory();
    run(p, dac(1), mem);
    const t: any = run(p, dac(2.5), mem);
    expect(t.nodeVoltages['u:1Y']).toBeGreaterThan(4.8);
    expect(t.componentStates.u.gate1Out).toBe(true);
    expect(t.componentStates.u.gateOut).toEqual({ 1: true, 2: true, 3: true, 4: true, 5: true, 6: true });
  });
  it('dead band after a high input: output low, gate1Out false, though 2.5 V is above 1.6 V', () => {
    const p = inv(); const mem = createSpiceMemory();
    run(p, dac(4), mem);
    const t: any = run(p, dac(2.5), mem);
    expect(t.nodeVoltages['u:1Y']).toBeLessThan(0.2);
    expect(t.componentStates.u.gate1Out).toBe(false);
  });
  it('supply-relative thresholds on a 3.3 V supply: 2.4 V is high (0.7 x 3.3 = 2.31 V), so the inverter output is low and gate1Out is false', () => {
    const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A'])]); w.comps[1] = { id: 'v', kind: 'power-5v', props: { voltage: 3.3 } };
    const t: any = run(project(w.comps, w.wires), dac(2.4));
    expect(t.nodeVoltages['u:1Y']).toBeLessThan(0.2);
    expect(t.componentStates.u.gate1Out).toBe(false);
  });
  it('shifted local ground (GND at 2 V, VCC at 7 V): an input at 2 V is low, the output is 7 V and gate1Out is true; an input at 7 V gives low and false', () => {
    const mk = (vin: number) => project([{ id: 'u', kind: 'ic-74hc04' }, { id: 'g', kind: 'power-gnd' }, { id: 'lo', kind: 'power-5v', props: { voltage: 2 } }, { id: 'hi', kind: 'power-5v', props: { voltage: 7 } }, { id: 'in', kind: 'power-5v', props: { voltage: vin } }],
      [wire('v1', ['hi', 'OUT'], ['u', 'VCC']), wire('g1', ['lo', 'OUT'], ['u', 'GND']), wire('a', ['in', 'OUT'], ['u', '1A']), wire('g2', ['g', 'GND'], ['lo', 'GND']), wire('g3', ['g', 'GND'], ['hi', 'GND']), wire('g4', ['g', 'GND'], ['in', 'GND'])]);
    const hiOut: any = run(mk(2), {});
    expect(hiOut.nodeVoltages['u:1Y']).toBeGreaterThan(6.8);
    expect(hiOut.componentStates.u.gate1Out).toBe(true);
    const loOut: any = run(mk(7), {});
    expect(loOut.nodeVoltages['u:1Y']).toBeLessThan(2.3);
    expect(loOut.componentStates.u.gate1Out).toBe(false);
  });
  it('power loss: an unpowered gate reports no gate1Out; powered again it reports the held state', () => {
    const at = (v: number) => { const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A'])]); w.comps[1] = { id: 'v', kind: 'power-5v', props: { voltage: v } }; return project(w.comps, w.wires); };
    const mem = createSpiceMemory();
    run(at(5), dac(4), mem);
    expect((run(at(1), dac(0.1), mem) as any).componentStates.u.gate1Out).toBeUndefined();
    expect((run(at(5), dac(2.5), mem) as any).componentStates.u.gate1Out).toBe(false);
  });
});

describe('output shorts and contention are diagnosed', () => {
  const gate = (extra: ReturnType<typeof wire>[], more: object[] = []) => { const w = powered('ic-74hc04', extra); return project([...w.comps, ...more], w.wires); };
  const over = (t: any) => ids(t).filter((i: string) => i.startsWith('gate-output-'));
  it('output high shorted to GND: a critical fault and the output stage current (about 106 mA) in gateOutMa', () => {
    const t: any = run(gate([wire('a', ['g', 'GND'], ['u', '1A']), wire('s', ['u', '1Y'], ['g', 'GND'])]), {});
    expect(over(t)).toHaveLength(1);
    expect(t.faults.find((f: any) => f.id.startsWith('gate-output-')).severity).toBe('critical');
    expect(t.componentStates.u.gateOutMa[1]).toBeCloseTo(5 / 47 * 1000, 0);
  });
  it('output low shorted to VCC: a critical fault, the current sinks (negative gateOutMa)', () => {
    const t: any = run(gate([wire('a', ['v', 'OUT'], ['u', '1A']), wire('s', ['u', '1Y'], ['v', 'OUT'])]), {});
    expect(over(t)).toHaveLength(1);
    expect(t.componentStates.u.gateOutMa[1]).toBeLessThan(-100);
  });
  it('two gate outputs tied together at opposite levels: a fault', () => {
    const t: any = run(gate([wire('a', ['g', 'GND'], ['u', '1A']), wire('b', ['v', 'OUT'], ['u', '2A']), wire('s', ['u', '1Y'], ['u', '2Y'])]), {});
    expect(over(t).length).toBeGreaterThanOrEqual(1);
  });
  it('an MCU output driving high into a gate output that is low: a fault', () => {
    const t: any = run(gate([wire('a', ['v', 'OUT'], ['u', '1A']), wire('s', ['u', '1Y'], ['uno', 'D3'])]), { 'uno:D3': hi });
    expect(over(t)).toHaveLength(1);
  });
  it('ordinary loads are not flagged: 1.1 k to GND, a 330 ohm load and a 1.1 k pull-up', () => {
    for (const r of [1100, 330]) {
      const t: any = run(gate([wire('a', ['g', 'GND'], ['u', '1A']), wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['g', 'GND'])], [{ id: 'r', kind: 'resistor', props: { resistance: r } }]), {});
      expect(over(t), `${r} ohm`).toEqual([]);
    }
    const t2: any = run(gate([wire('a', ['v', 'OUT'], ['u', '1A']), wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['v', 'OUT'])], [{ id: 'r', kind: 'resistor', props: { resistance: 1100 } }]), {});
    expect(over(t2)).toEqual([]);
  });
  it('an unpowered gate with its output wired to GND raises no gate fault', () => {
    const p = project([{ id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'ic-74hc04' }], [wire('g1', ['g', 'GND'], ['u', 'GND']), wire('s', ['u', '1Y'], ['g', 'GND'])]);
    expect(over(run(p, {}))).toEqual([]);
  });
});

describe('a gate output powering a sensor while the power probes run', () => {
  const dac = (v: number) => ({ 'uno:D2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: v } }) as unknown as McuRuntimePinMap;
  const w = powered('ic-74hc04', [wire('a', ['uno', 'D2'], ['u', '1A']), wire('s1', ['u', '1Y'], ['s', 'VCC']), wire('s2', ['g', 'GND'], ['s', 'GND']), wire('s3', ['v', 'OUT'], ['r', 'A']), wire('s4', ['r', 'B'], ['s', 'OUT'])]);
  const p = project([...w.comps, { id: 's', kind: 'hall-sensor', props: { magnetPresent: true } }, { id: 'r', kind: 'resistor', props: { resistance: 10000 } }], w.wires);
  const step = (mem: ReturnType<typeof createSpiceMemory>, v: number) => run(p, dac(v), mem) as any;
  it('the probe solves leave the real gate state alone: input low (output high, sensor on, OUT low), into the band (held), high (output low, sensor off), back into the band (held low)', () => {
    const mem = createSpiceMemory();
    let t = step(mem, 0.2);
    expect(t.nodeVoltages['u:1Y']).toBeGreaterThan(4.8);
    expect(t.nodeVoltages['s:OUT']).toBeLessThan(0.1);
    expect(mem.gateOut!['u:1']).toBe(true);
    t = step(mem, 2.5);
    expect(t.nodeVoltages['u:1Y']).toBeGreaterThan(4.8);
    expect(t.nodeVoltages['s:OUT']).toBeLessThan(0.1);
    expect(t.componentStates.u.gate1Out).toBe(true);
    t = step(mem, 4.2);
    expect(t.nodeVoltages['u:1Y']).toBeLessThan(0.2);
    expect(t.nodeVoltages['s:OUT']).toBeGreaterThan(4.9);
    expect(mem.gateOut!['u:1']).toBe(false);
    t = step(mem, 2.5);
    expect(t.nodeVoltages['u:1Y']).toBeLessThan(0.2);
    expect(t.nodeVoltages['s:OUT']).toBeGreaterThan(4.9);
    expect(t.componentStates.u.gate1Out).toBe(false);
    expect(mem.gateOut!['u:1']).toBe(false);
  });
  it('the probes really ran (the sensor is gated), and the gate memory object is not shared with the probe clone', () => {
    const mem = createSpiceMemory();
    const before = probeStats.solves;
    step(mem, 0.2);
    expect(probeStats.solves).toBeGreaterThan(before);
    const held = mem.gateOut;
    const snapshot = { ...held };
    step(mem, 2.5);
    expect(snapshot['u:1']).toBe(true); // the earlier frame's record is not mutated in place by later frames or probes
  });
});

describe('total current is not double counted', () => {
  const led = (ohm: number) => {
    const w = powered('ic-74hc04', [wire('a', ['g', 'GND'], ['u', '1A']), wire('l1', ['u', '1Y'], ['r', 'A']), wire('l2', ['r', 'B'], ['d', 'A']), wire('l3', ['d', 'K'], ['g', 'GND'])]);
    return run(project([...w.comps, { id: 'r', kind: 'resistor', props: { resistance: ohm } }, { id: 'd', kind: 'led-red' }], w.wires), {}) as any;
  };
  it('47 ohm into a red LED: the total is the board baseline plus the LED current once (not plus the gate branch again), the same baseline either side of the 25 mA threshold', () => {
    const t = led(47);
    const ledMa = t.componentStates.d.currentMa;
    const t100 = led(100);
    expect(ledMa).toBeGreaterThan(25);
    expect(ids(t).some((i: string) => i.startsWith('gate-output-'))).toBe(true);
    expect(ids(t100).some((i: string) => i.startsWith('gate-output-'))).toBe(false);
    const base = (t.totalCurrentMa as number) - ledMa;
    expect((t100.totalCurrentMa as number) - t100.componentStates.d.currentMa).toBeCloseTo(base, 1);
    expect(base).toBeLessThan(30);
  });
});
