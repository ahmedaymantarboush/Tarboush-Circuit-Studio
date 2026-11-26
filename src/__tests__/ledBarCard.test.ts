// led-bar-graph against Broadcom HDSP-4830 (data sheet AV02-1798EN, 8 July 2024): 20 pins, ten independent red AlInGaP LEDs, anode a..j on pins 1..10,
// cathode a..j on pins 20..11; VF typ 2.05 V (max 2.5 V) at 20 mA; DC forward current 30 mA per LED; peak wavelength 631 nm.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { normalizeTcsProject } from '../services/exportService';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'led-bar-graph')!;
type Seg = { currentMa: number; lit: boolean };
/** 5 V through `ohms` into each listed anode; `grounded` lists the segments whose cathode goes to GND. */
const rig = (lit: number[], grounded: number[], ohms = 150) => {
  const parts: any[] = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'b', kind: 'led-bar-graph' }];
  const wires: any[] = [];
  lit.forEach((n) => {
    parts.push({ id: `r${n}`, kind: 'resistor', props: { resistance: ohms } });
    wires.push(wire(`va${n}`, ['v', 'OUT'], [`r${n}`, 'A']), wire(`ra${n}`, [`r${n}`, 'B'], ['b', `A${n}`]));
  });
  grounded.forEach((n) => wires.push(wire(`k${n}`, ['b', `K${n}`], ['g', 'GND'])));
  const t = run(circuit(parts, wires), 5).tel as any;
  return { segs: (t.componentStates.b?.segments ?? []) as Seg[], vA: (n: number) => t.nodeVoltages[`b:A${n}`] as number, ids: (t.faults ?? []).map((f: { id: string }) => f.id) as string[], total: t.totalCurrentMa as number };
};

describe('led-bar-graph against Broadcom HDSP-4830', () => {
  it('pins follow the sheet: ten anodes A1..A10 and ten separate cathodes K1..K10, no shared GND pin (20 pins)', () => {
    const ids = part.pins.map((p) => p.id);
    expect(ids).toHaveLength(20);
    for (let i = 1; i <= 10; i++) { expect(ids).toContain(`A${i}`); expect(ids).toContain(`K${i}`); }
    expect(ids).not.toContain('GND');
  });
  it('one segment: 5 V, 150 ohm, A3 to K3 to ground gives the sheet band VF 2.05 V +/- 0.1 V and the matching current', () => {
    const x = rig([3], [3]);
    expect(x.vA(3)).toBeGreaterThanOrEqual(1.95); expect(x.vA(3)).toBeLessThanOrEqual(2.15);
    expect(x.segs[2].currentMa).toBeGreaterThan(18); expect(x.segs[2].currentMa).toBeLessThan(21);
    expect(x.segs[2].lit).toBe(true);
    expect(x.segs[0].lit).toBe(false);
    expect(x.segs).toHaveLength(10);
  });
  it('segments are independent: A1 and A10 lit with their own cathodes, A5 driven with K5 left open stays dark', () => {
    const x = rig([1, 5, 10], [1, 10]);
    expect(x.segs[0].currentMa).toBeGreaterThan(18);
    expect(x.segs[9].currentMa).toBeGreaterThan(18);
    expect(x.segs[4].currentMa).toBeLessThan(0.01);
    expect(x.segs[4].lit).toBe(false);
  });
  it('the supply total counts the lit segments only: two segments at about 20 mA each read about 40 mA', () => {
    const x = rig([2, 4], [2, 4]);
    expect(x.total).toBeGreaterThan(36); expect(x.total).toBeLessThan(42);
  });
  it('overcurrent follows the sheet 30 mA DC limit per segment: 22 ohm (about 130 mA) warns, 150 ohm (about 20 mA) does not', () => {
    expect(rig([1], [1], 22).ids).toContain('led-overcurrent-b-1');
    expect(rig([1], [1], 150).ids.filter((i) => i.startsWith('led-overcurrent'))).toHaveLength(0);
    expect(rig([1], [1], 80).ids).toContain('led-overcurrent-b-1'); // about 37 mA
    expect(rig([1], [1], 110).ids).not.toContain('led-overcurrent-b-1'); // about 27 mA
  });
  it('a lit segment with a ground return raises no floating-subcircuit fault', () => {
    expect(rig([1], [1]).ids.filter((i) => /floating/.test(i))).toHaveLength(0);
  });
  it('a hard drive (24 V through 1 ohm into one segment) converges and keeps the anode under 8 V', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 24 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }, { id: 'b', kind: 'led-bar-graph' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', 'A7']), wire('3', ['b', 'K7'], ['g', 'GND'])]), 5).tel as any;
    expect(t.nodeVoltages['b:A7']).toBeGreaterThan(0.5); expect(t.nodeVoltages['b:A7']).toBeLessThan(8);
    expect((t.faults ?? []).filter((f: { id: string }) => /converge/.test(f.id))).toHaveLength(0);
  });
  it('a segment with a 3.8 V forward voltage prop (a different LED colour) also survives 24 V through 1 ohm: the exponent clamp follows the calibration point', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 24 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }, { id: 'b', kind: 'led-bar-graph', props: { forwardVoltage: 3.8 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', 'A7']), wire('3', ['b', 'K7'], ['g', 'GND'])]), 5).tel as any;
    expect(Number.isFinite(t.nodeVoltages['b:A7'])).toBe(true);
    expect((t.faults ?? []).filter((f: { id: string }) => /converge/.test(f.id))).toHaveLength(0);
    expect(t.componentStates.b.segments[6].currentMa).toBeGreaterThan(15000);
  });
  it('a segment conducts DC like an LED: a node reached only through the segment (K2 into a dead-end resistor) is not called floating, same as led-red', () => {
    const mk = (kind: string, a: string, k: string) => run(circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'r3', kind: 'resistor', props: { resistance: 1000 } }, { id: 'b', kind }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', a]), wire('3', ['b', k], ['r3', 'A'])]), 5).tel as any;
    const ids = (t: any) => (t.faults ?? []).map((f: { id: string }) => f.id).filter((i: string) => /floating/.test(i));
    expect(ids(mk('led-red', 'A', 'K'))).toEqual(ids(mk('led-bar-graph', 'A2', 'K2')));
  });
  it('a saved project that wired the old shared GND pin loads with a loud notice and a simulation warning (the wire is kept, nothing is silently dropped)', () => {
    const p = circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'b', kind: 'led-bar-graph' }],
      [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', 'A1']), wire('oldgnd', ['b', 'GND'], ['g', 'GND'])]);
    const n = normalizeTcsProject(JSON.parse(JSON.stringify(p)));
    expect(n.project.wires).toHaveLength(3);
    expect(n.diagnostics.some((d) => /oldgnd/.test(d) && /K1/.test(d) && /GND/.test(d))).toBe(true);
    const t = run(n.project, 5).tel as any;
    expect((t.faults ?? []).map((f: { id: string }) => f.id)).toContain('led-bar-old-gnd-b');
    expect(t.componentStates.b.segments[0].lit).toBe(false);
  });
  it('a project without the old pin gets neither the notice nor the warning', () => {
    const p = circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'b', kind: 'led-bar-graph' }],
      [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['b', 'A1']), wire('3', ['b', 'K1'], ['g', 'GND'])]);
    const n = normalizeTcsProject(JSON.parse(JSON.stringify(p)));
    expect(n.diagnostics.filter((d) => /bar graph/i.test(d))).toHaveLength(0);
    expect((run(n.project, 5).tel as any).faults.map((f: { id: string }) => f.id)).not.toContain('led-bar-old-gnd-b');
  });
  it('catalog: HDSP-4830, the Broadcom sheet link, 30 mA DC per segment, 631 nm red', () => {
    const s = part.specs as Record<string, string>;
    expect(part.partNumber).toBe('HDSP-4830');
    expect(part.datasheetUrl).toBe('https://docs.broadcom.com/doc/AV02-1798EN');
    expect(s.MaxCurrent).toBe('30 mA DC per segment');
    expect(s.Peak).toBe('631 nm');
    expect(s.ForwardVoltage).toBe('2.05V');
    expect(s.Color).toBe('Red (AlInGaP)');
    expect((part.defaultProps as Record<string, number>).maxCurrentMa).toBe(30);
  });

  it('the default per-segment limit is 30 mA with no maxCurrentMa prop: 30.7 mA (95 ohm) warns, 29.2 mA (100 ohm) does not', () => {
    const one = (ohms: number) => rig([1], [1], ohms);
    const hot = one(95), ok = one(100);
    expect(hot.segs[0].currentMa).toBeGreaterThan(30);
    expect(hot.ids).toContain('led-overcurrent-b-1');
    expect(ok.segs[0].currentMa).toBeLessThan(30);
    expect(ok.segs[0].currentMa).toBeGreaterThan(28);
    expect(ok.ids).not.toContain('led-overcurrent-b-1');
  });
  it('lit means brightness above 0.05 of the 15 mA reference, i.e. above 0.75 mA: 0.80 mA (3.9 k) is lit, 0.74 mA (4.2 k) is not', () => {
    const lit = rig([1], [1], 3900).segs[0], dark = rig([1], [1], 4200).segs[0];
    expect(lit.currentMa).toBeGreaterThan(0.75);
    expect(lit.lit).toBe(true);
    expect(dark.currentMa).toBeLessThan(0.75);
    expect(dark.lit).toBe(false);
  });
});
