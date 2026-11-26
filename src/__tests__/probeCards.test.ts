// Live voltage probe, multimeter (DC voltage only) and 4-channel scope pod: `ideal` cards. Each reads the solved node voltage of the net its pin is on, loads nothing (infinite input impedance), has no range limit and no noise.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { SimulationEngine } from '../simulation/simulationEngine';
import { probeReading } from '../simulation/probeReading';
import { circuit, near, run, wire } from './golden/harness';

const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const base = (extra: Array<{ id: string; kind: string; props?: Record<string, unknown> }>, wires: ReturnType<typeof wire>[], vsrc = 5) => circuit(
  [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: vsrc } }, { id: 'r1', kind: 'resistor', props: { resistance: 10000 } }, { id: 'r2', kind: 'resistor', props: { resistance: 10000 } }, ...extra],
  // 5 V -> r1 -> mid -> r2 -> GND
  [wire('w1', ['v', 'OUT'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['r2', 'A']), wire('w3', ['r2', 'B'], ['g', 'GND']), ...wires]);
const volts = (p: any) => (run(p, 3).tel as any).nodeVoltages as Record<string, number>;
/** Current out of the 5 V source in mA: a probe that loaded the net would change it. */
const total = (p: any) => (run(p, 3).tel as any).sourceCurrentsMa.v as number;

describe('catalog entries say what the parts do', () => {
  it('probe: pin IN, no range claim (it reads any solved voltage)', () => {
    expect(part('voltage-probe').pins.map((p) => p.id)).toEqual(['IN']);
    expect(JSON.stringify(part('voltage-probe').specs)).not.toMatch(/0V.36V/);
  });
  it('multimeter: pins VPLUS and COM, named and described as DC voltage only (no current or resistance mode exists)', () => {
    const m = part('multimeter-node');
    expect(m.pins.map((p) => p.id)).toEqual(['VPLUS', 'COM']);
    expect(m.name).not.toMatch(/I|Ω/);
    expect(m.name).toMatch(/DC voltage/i);
    expect(JSON.stringify(m.specs)).not.toMatch(/4\.5/);
  });
  it('scope pod: CH1..CH4 and GND pins', () => {
    expect(part('oscilloscope-probe').pins.map((p) => p.id)).toEqual(['CH1', 'CH2', 'CH3', 'CH4', 'GND']);
  });
  it('all three classify as electrical', () => {
    for (const k of ['voltage-probe', 'multimeter-node', 'oscilloscope-probe']) expect(partCoverage(part(k) as never).level, k).toBe('electrical');
  });
});

describe('voltage-probe', () => {
  const p = (extra = true, vsrc = 5) => base(extra ? [{ id: 'p', kind: 'voltage-probe' }] : [], extra ? [wire('wp', ['p', 'IN'], ['r1', 'B'])] : [], vsrc);
  it('reads 2.5 V at the middle of a 5 V divider of two 10 k resistors', () => {
    expect(near(volts(p())['p:IN'], 2.5, 0.001)).toBe(true);
  });
  it('does not load the net: the divider voltage and the source current are the same with and without the probe', () => {
    expect(near(volts(p())['r1:B'], volts(p(false))['r1:B'], 1e-6, 1e-6)).toBe(true);
    expect(near(total(p()), total(p(false)), 1e-6, 1e-6)).toBe(true);
  });
  it('has no 36 V limit: a 48 V source reads 24 V at the middle', () => {
    expect(near(volts(p(true, 48))['p:IN'], 24, 0.001)).toBe(true);
  });
});

describe('multimeter-node', () => {
  const m = (plus: [string, string], com: [string, string]) => base([{ id: 'm', kind: 'multimeter-node' }], [wire('wa', ['m', 'VPLUS'], plus), wire('wb', ['m', 'COM'], com)]);
  it('reads V+ minus COM: across the top 10 k 2.5 V, with the leads swapped -2.5 V, 5 V to ground', () => {
    const a = volts(m(['r1', 'A'], ['r1', 'B']));
    expect(near(a['m:VPLUS'] - a['m:COM'], 2.5, 0.001)).toBe(true);
    const b = volts(m(['r1', 'B'], ['r1', 'A']));
    expect(near(b['m:VPLUS'] - b['m:COM'], -2.5, 0.001)).toBe(true);
    const c = volts(m(['r1', 'A'], ['g', 'GND']));
    expect(near(c['m:VPLUS'] - c['m:COM'], 5, 0.001)).toBe(true);
  });
  it('does not load the circuit: source current equals the divider current (0.25 mA)', () => {
    expect(near(total(m(['r1', 'A'], ['r1', 'B'])), 0.25, 0.01)).toBe(true);
  });
});

describe('oscilloscope-probe', () => {
  const proj = () => base([{ id: 's', kind: 'oscilloscope-probe' }], [wire('c1', ['s', 'CH1'], ['r1', 'A']), wire('c2', ['s', 'CH2'], ['r1', 'B']), wire('c3', ['s', 'CH3'], ['g', 'GND']), wire('c4', ['s', 'CH4'], ['r2', 'A']), wire('cg', ['s', 'GND'], ['g', 'GND'])]);
  it('solver: CH1 5 V, CH2 2.5 V, CH3 0 V, CH4 2.5 V', () => {
    const v = volts(proj());
    expect([v['s:CH1'], v['s:CH2'], v['s:CH3'], v['s:CH4']].map((x) => Math.round(x * 1000) / 1000)).toEqual([5, 2.5, 0, 2.5]);
  });
  it('engine: the scope buffer holds the four channel voltages of the pod, in order', () => {
    const e = new SimulationEngine({ ...(proj() as any), boards: [], activeBoardId: '' });
    for (let i = 0; i < 3; i++) e.step(20);
    const last = e.getScopeSamples().at(-1)!.channels.map((x) => Math.round(x * 1000) / 1000);
    expect(last).toEqual([5, 2.5, 0, 2.5]);
  });
  it('an unwired channel reads 0 V', () => {
    const p = base([{ id: 's', kind: 'oscilloscope-probe' }], [wire('c1', ['s', 'CH1'], ['r1', 'A'])]);
    const e = new SimulationEngine({ ...(p as any), boards: [], activeBoardId: '' });
    for (let i = 0; i < 3; i++) e.step(20);
    expect(e.getScopeSamples().at(-1)!.channels.map((x) => Math.round(x * 1000) / 1000)).toEqual([5, 0, 0, 0]);
  });
});

describe('probeReading, fed by the real solver (what the canvas shows)', () => {
  const R = (id: string) => ({ id, kind: 'resistor', props: { resistance: 1000 } });
  const G = { id: 'g', kind: 'power-gnd' };
  const V = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
  const loop = [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])];
  const read = (kind: 'voltage-probe' | 'multimeter-node', id: string, comps: any[], ws: any[]) => {
    const p = circuit(comps, ws);
    return probeReading(kind, id, volts(p));
  };
  it('a wired probe reads its net, and a probe on 0 V reads 0, not open', () => {
    expect(read('voltage-probe', 'p', [G, V, R('r'), { id: 'p', kind: 'voltage-probe' }], [...loop, wire('3', ['p', 'IN'], ['r', 'A'])])).toBe(5);
    expect(read('voltage-probe', 'p', [G, V, R('r'), { id: 'p', kind: 'voltage-probe' }], [...loop, wire('3', ['p', 'IN'], ['r', 'B'])])).toBe(0);
  });
  it('an unwired probe is open (its pin has no value: no DC path to ground)', () => {
    const comps = [G, V, R('r'), { id: 'p', kind: 'voltage-probe' }];
    expect(volts(circuit(comps, loop))['p:IN']).toBeUndefined();
    expect(read('voltage-probe', 'p', comps, loop)).toBeNull();
  });
  it('an unwired instrument lead raises no floating-subnet warning (it reads open, it is not a circuit fault); a floating resistor still does', () => {
    const f = (comps: any[], ws: any[]) => ((run(circuit(comps, ws), 3).tel as any).faults as any[]).filter((x) => x.id === 'floating-subnet');
    expect(f([G, V, R('r'), { id: 'p', kind: 'voltage-probe' }, { id: 's', kind: 'oscilloscope-probe' }], loop)).toEqual([]);
    const w = f([G, V, R('r'), R('f'), { id: 'p', kind: 'voltage-probe' }], [...loop, wire('3', ['p', 'IN'], ['f', 'A'])]);
    expect(w).toHaveLength(1);
    expect(w[0].nodeIds).toEqual(['f']);
  });
  it('a multimeter with COM unwired is open (the COM pin has no value, so it cannot be read as ground)', () => {
    const comps = [G, V, R('r'), { id: 'm', kind: 'multimeter-node' }];
    const ws = [...loop, wire('3', ['m', 'VPLUS'], ['r', 'A'])];
    expect(volts(circuit(comps, ws))['m:COM']).toBeUndefined();
    expect(read('multimeter-node', 'm', comps, ws)).toBeNull();
  });
  it('a multimeter with V+ unwired is open; with both leads wired it reads V+ minus COM', () => {
    const comps = [G, V, R('r'), { id: 'm', kind: 'multimeter-node' }];
    expect(read('multimeter-node', 'm', comps, [...loop, wire('3', ['m', 'COM'], ['r', 'B'])])).toBeNull();
    expect(read('multimeter-node', 'm', comps, [...loop, wire('3', ['m', 'VPLUS'], ['r', 'A']), wire('4', ['m', 'COM'], ['r', 'B'])])).toBe(5);
  });
  it('a probe on a floating net is open', () => {
    expect(read('voltage-probe', 'p', [G, V, R('r'), R('f'), { id: 'p', kind: 'voltage-probe' }], [...loop, wire('3', ['p', 'IN'], ['f', 'A'])])).toBeNull();
  });
  it('a multimeter with both leads on a floating resistor is open', () => {
    expect(read('multimeter-node', 'm', [G, V, R('r'), R('f'), { id: 'm', kind: 'multimeter-node' }], [...loop, wire('3', ['m', 'VPLUS'], ['f', 'A']), wire('4', ['m', 'COM'], ['f', 'B'])])).toBeNull();
  });
});
