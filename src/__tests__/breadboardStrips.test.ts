// Half breadboard BB-400: 60 five-hole strips (30 positions x rows a-e / f-j) and 4 rails, every one its own pin and net.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { getPinWorldXY } from '../components/CircuitCanvas';
import { BB_H, BB_LEGACY_ALIAS, BB_POSITIONS, BB_RAIL_IDS, BB_W, bbStripId, canonicalBreadboardProject, canonicalBreadboardWires } from '../parts/breadboardStrips';
import { normalizeTcsProject } from '../services/exportService';
import { circuit, near, run, wire } from './golden/harness';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'breadboard-half')!;
const STRIPS = (['AE', 'FJ'] as const).flatMap((h) => Array.from({ length: BB_POSITIONS }, (_, i) => bbStripId(i + 1, h)));
const ALL = [...BB_RAIL_IDS, ...STRIPS];

/** 5 V on pin `s`; a 1 k resistor from every pin of the board to GND. Returns the voltage at each resistor's board end. */
function probeAll(s: string): Record<string, number> {
  const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-half' }];
  const ws = [wire('src', ['v', 'OUT'], ['b', s])];
  ALL.forEach((p, i) => {
    comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: 1000 } });
    ws.push(wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`b${i}`, [`r${i}`, 'B'], ['g', 'GND']));
  });
  const nv = (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
  return Object.fromEntries(ALL.map((p, i) => [p, nv[`r${i}:A`]]));
}

describe('the 64 pins', () => {
  it('4 rails and 60 strips, ids unique, 30 positions x 2 halves', () => {
    expect(part.pins.map((p) => p.id)).toEqual([...BB_RAIL_IDS.slice(0, 2), ...STRIPS, ...BB_RAIL_IDS.slice(2)]);
    expect(new Set(part.pins.map((p) => p.id)).size).toBe(64);
    expect(STRIPS).toHaveLength(60);
    expect(STRIPS[0]).toBe('C01_AE');
    expect(STRIPS[59]).toBe('C30_FJ');
  });
  it('real geometry: every pin inside the body, no two pins closer than the 12 px hit box (the hit box is 12 px, so boxes never overlap)', () => {
    const pts = part.pins.map((p) => getPinWorldXY(0, 0, part.width, part.height, p, 0));
    expect(part.width).toBe(BB_W);
    expect(part.height).toBe(BB_H);
    for (const pt of pts) { expect(pt.x).toBeGreaterThan(6); expect(pt.x).toBeLessThan(BB_W - 6); expect(pt.y).toBeGreaterThan(6); expect(pt.y).toBeLessThan(BB_H - 6); }
    let min = 1e9;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
    expect(min).toBeGreaterThanOrEqual(12); // 2.54 mm at 12 px per hole; the 12 px hit boxes then do not overlap
  });
  it('the last position fits inside the body (the old drawing put columns 28 to 30 outside it)', () => {
    const last = part.pins.find((p) => p.id === 'C30_AE')!;
    expect(getPinWorldXY(0, 0, part.width, part.height, last, 0).x).toBeLessThan(BB_W - 12);
  });
});

describe('every pin is its own net (all 64 x 64 pairs, one solve per source pin)', () => {
  for (const s of ALL) {
    it(`5 V on ${s} reaches only ${s}`, () => {
      const v = probeAll(s);
      for (const t of ALL) {
        if (t === s) expect(near(v[t], 5, 0.001), `${s} own`).toBe(true);
        else expect(v[t], `${s} -> ${t}`).toBeLessThan(0.05);
      }
    });
  }
});

describe('rails and jumpers', () => {
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push([BB_RAIL_IDS[i], BB_RAIL_IDS[j]]);
  it('there are exactly SIX unordered pairs among the four rails', () => expect(pairs).toHaveLength(6));
  for (const [a, b] of pairs) {
    it(`rail ${a} is not joined to rail ${b}, and a jumper between them joins them`, () => {
      expect(probeAll(a)[b]).toBeLessThan(0.05);
      const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-half' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }];
      const ws = [wire('1', ['v', 'OUT'], ['b', a]), wire('j', ['b', a], ['b', b]), wire('2', ['b', b], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
      expect(near(((run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>)['r:A'], 5, 0.001)).toBe(true);
    });
  }
  it('a jumper between two strips joins exactly those two and nothing else', () => {
    const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-half' }];
    const ws = [wire('src', ['v', 'OUT'], ['b', 'C03_AE']), wire('j', ['b', 'C03_AE'], ['b', 'C03_FJ'])];
    ALL.forEach((p, i) => { comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: 1000 } }); ws.push(wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`b${i}`, [`r${i}`, 'B'], ['g', 'GND'])); });
    const nv = (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
    ALL.forEach((p, i) => { const high = p === 'C03_AE' || p === 'C03_FJ'; expect(nv[`r${i}:A`] > 4.9, p).toBe(high); });
  });
});

describe('old pin ids: ROW_1, 5, 10, 15, 20, 25', () => {
  const TABLE: Record<string, string> = { ROW_1: 'C01_AE', ROW_5: 'C05_AE', ROW_10: 'C10_AE', ROW_15: 'C15_AE', ROW_20: 'C20_AE', ROW_25: 'C25_AE' };
  it('the alias table is exactly this (old id -> upper half, rows a to e, of the same position)', () => expect({ ...BB_LEGACY_ALIAS }).toEqual(TABLE));
  it('every target is a real pin of the part and no old id is a pin any more', () => {
    for (const [old, now] of Object.entries(TABLE)) { expect(part.pins.some((p) => p.id === now), now).toBe(true); expect(part.pins.some((p) => p.id === old), old).toBe(false); }
  });
  for (const [old, now] of Object.entries(TABLE)) {
    it(`${old} is electrically the same strip as ${now}, and nothing else`, () => {
      const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-half' }];
      const ws = [wire('src', ['v', 'OUT'], ['b', old])];
      ALL.forEach((p, i) => { comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: 1000 } }); ws.push(wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`b${i}`, [`r${i}`, 'B'], ['g', 'GND'])); });
      const nv = (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
      ALL.forEach((p, i) => expect(nv[`r${i}:A`] > 4.9, `${old} vs ${p}`).toBe(p === now));
    });
  }
  it('an id that is not on a half breadboard is left alone (another part may have a pin called ROW_5)', () => {
    const proj = { components: [{ id: 'x', kind: 'resistor' }, { id: 'b', kind: 'breadboard-half' }], wires: [wire('1', ['x', 'ROW_5'], ['b', 'ROW_5'])] };
    const w = canonicalBreadboardWires(proj)[0];
    expect(w.from.pinId).toBe('ROW_5');
    expect(w.to.pinId).toBe('C05_AE');
  });
  it('the same project object comes back when nothing needs changing', () => {
    const proj = { components: [{ id: 'b', kind: 'breadboard-half' }], wires: [wire('1', ['b', 'C05_AE'], ['b', 'TOP_PLUS'])] };
    expect(canonicalBreadboardProject(proj)).toBe(proj);
  });
  it('load, save, reload: wire id, waypoints and the other end are kept, the end moves to the strip, a second load changes nothing', () => {
    const raw = { format: 'tarboush-project', version: 1, name: 'old', boards: [], components: [{ id: 'b', kind: 'breadboard-half', x: 100, y: 100 }, { id: 'r', kind: 'resistor', x: 0, y: 0 }], wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'ROW_5' }, to: { nodeId: 'r', pinId: 'A' }, waypoints: [{ x: 10, y: 20 }] }] };
    const one = normalizeTcsProject(JSON.parse(JSON.stringify(raw)));
    expect(one.project.wires[0]).toMatchObject({ id: 'w1', from: { nodeId: 'b', pinId: 'C05_AE' }, to: { nodeId: 'r', pinId: 'A' }, waypoints: [{ x: 10, y: 20 }] });
    expect(one.diagnostics.join(' ')).toMatch(/ROW_5.*C05_AE/);
    const two = normalizeTcsProject(JSON.parse(JSON.stringify(one.project)));
    expect(two.project.wires).toEqual(one.project.wires);
    expect(two.diagnostics.join(' ')).not.toMatch(/half breadboard/);
  });
  it('wire position: an end on ROW_5 is drawn at the pin of C05_AE, inside the body', () => {
    const pin = part.pins.find((p) => p.id === 'C05_AE')!;
    const pt = getPinWorldXY(100, 100, part.width, part.height, pin, 0);
    expect(pt).toEqual({ x: 100 + 30 + 4 * 12, y: 100 + 54 });
  });
  it('the legacy rail notice still fires for TOP/BOT rails wired on both and not joined', () => {
    const raw = { format: 'tarboush-project', version: 1, name: 'old', boards: [], components: [{ id: 'b', kind: 'breadboard-half', x: 0, y: 0 }, { id: 'r', kind: 'resistor', x: 0, y: 0 }], wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'TOP_PLUS' }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'BOT_PLUS' }, to: { nodeId: 'r', pinId: 'B' } }] };
    expect(normalizeTcsProject(raw).diagnostics.join(' ')).toMatch(/TOP_PLUS and BOT_PLUS are now independent rails/);
  });
});
