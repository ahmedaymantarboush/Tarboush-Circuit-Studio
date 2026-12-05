// Mini breadboard BB-170: all 34 strips (17 columns x rows a-e / f-j) are pins, and a project saved when the board had 4 column pins
// (COL_1, 5, 10, 15) still opens with every wire on the net it was on. Ledger row: breadboard-sample-pins.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { BreadboardArt } from '../components/BreadboardArt';
import { getPinWorldXY } from '../components/CircuitCanvas';
import { BB_LAYOUTS, BB_MINI_H, BB_MINI_LEGACY_ALIAS, BB_MINI_POSITIONS, BB_MINI_W, bbStripId, canonicalBreadboardPin, canonicalBreadboardProject, canonicalBreadboardWires } from '../parts/breadboardStrips';
import { exportKicadNetlist, exportSchematicSvg, exportSpiceNetlist, normalizeTcsProject } from '../services/exportService';
import { buildNets } from '../simulation/devices/factory';
import { circuit, near, run, wire } from './golden/harness';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const part = COMPONENT_CATALOG.find((c) => c.kind === 'breadboard-mini')!;
const STRIPS = (['AE', 'FJ'] as const).flatMap((h) => Array.from({ length: BB_MINI_POSITIONS }, (_, i) => bbStripId(i + 1, h)));
type C = { id: string; kind: string; props?: Record<string, unknown> };

/** 5 V on pin `s`; a 1 k resistor from every strip of the board to GND. Returns the voltage at each resistor's board end. */
function probeAll(s: string): Record<string, number> {
  const comps: C[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-mini' }];
  const ws = [wire('src', ['v', 'OUT'], ['b', s])];
  STRIPS.forEach((p, i) => {
    comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: 1000 } });
    ws.push(wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`b${i}`, [`r${i}`, 'B'], ['g', 'GND']));
  });
  const nv = (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
  return Object.fromEntries(STRIPS.map((p, i) => [p, nv[`r${i}:A`]]));
}

describe('the 34 pins', () => {
  it('17 columns x 2 strips, no rails, ids unique, upper strips first', () => {
    expect(part.pins.map((p) => p.id)).toEqual(STRIPS);
    expect(new Set(part.pins.map((p) => p.id)).size).toBe(34);
    expect(STRIPS[0]).toBe('C01_AE');
    expect(STRIPS[16]).toBe('C17_AE');
    expect(STRIPS[17]).toBe('C01_FJ');
    expect(STRIPS[33]).toBe('C17_FJ');
    expect(part.pins.some((p) => /PLUS|MINUS/.test(p.id))).toBe(false);
    expect(part.pins.map((p) => p.label).slice(0, 2)).toEqual(['1 a-e', '2 a-e']); // the half board's label style
  });
  it('real geometry: every pin inside the body, no two pins closer than the 12 px hit box, the card keeps its size', () => {
    const pts = part.pins.map((p) => getPinWorldXY(0, 0, part.width, part.height, p, 0));
    expect(part.width).toBe(BB_MINI_W);
    expect(part.height).toBe(BB_MINI_H);
    for (const pt of pts) { expect(pt.x).toBeGreaterThan(6); expect(pt.x).toBeLessThan(BB_MINI_W - 6); expect(pt.y).toBeGreaterThan(6); expect(pt.y).toBeLessThan(BB_MINI_H - 6); }
    let min = 1e9;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
    expect(min).toBeGreaterThanOrEqual(12);
  });
  it('the description no longer says that only 4 are exposed', () => {
    const d = (part as any).description ?? (part as any).desc ?? '';
    expect(d).not.toMatch(/only 4/i);
    expect(d).toMatch(/34/);
  });
});

describe('every pin is its own net (all 34 x 34 pairs, one solve per source pin)', () => {
  for (const s of STRIPS) {
    it(`5 V on ${s} reaches only ${s}`, () => {
      const v = probeAll(s);
      for (const t of STRIPS) {
        if (t === s) expect(near(v[t], 5, 0.001), `${s} own`).toBe(true);
        else expect(v[t], `${s} -> ${t}`).toBeLessThan(0.05);
      }
    });
  }
});

describe('old pin ids: COL_1, 5, 10, 15', () => {
  const TABLE: Record<string, string> = { COL_1: 'C01_AE', COL_5: 'C05_AE', COL_10: 'C10_AE', COL_15: 'C15_AE' };
  it('the alias table is exactly this (old id -> upper strip of the same column)', () => expect({ ...BB_MINI_LEGACY_ALIAS }).toEqual(TABLE));
  it('every target is a real pin and no old id is a pin any more', () => {
    for (const [old, now] of Object.entries(TABLE)) { expect(part.pins.some((p) => p.id === now), now).toBe(true); expect(part.pins.some((p) => p.id === old), old).toBe(false); }
  });
  for (const [old, now] of Object.entries(TABLE)) {
    it(`${old} is electrically the same strip as ${now}, and nothing else`, () => {
      const comps: C[] = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'b', kind: 'breadboard-mini' }];
      const ws = [wire('src', ['v', 'OUT'], ['b', old])];
      STRIPS.forEach((p, i) => { comps.push({ id: `r${i}`, kind: 'resistor', props: { resistance: 1000 } }); ws.push(wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`b${i}`, [`r${i}`, 'B'], ['g', 'GND'])); });
      const nv = (run(circuit(comps, ws), 3).tel as any).nodeVoltages as Record<string, number>;
      STRIPS.forEach((p, i) => expect(nv[`r${i}:A`] > 4.9, `${old} vs ${p}`).toBe(p === now));
    });
  }
  it('an old id is only an old id on the board it belonged to: ROW_5 on a mini, COL_5 on a half board or a resistor are left alone', () => {
    const proj = { components: [{ id: 'm', kind: 'breadboard-mini' }, { id: 'h', kind: 'breadboard-half' }, { id: 'x', kind: 'resistor' }], wires: [wire('1', ['m', 'ROW_5'], ['h', 'COL_5']), wire('2', ['x', 'COL_5'], ['m', 'COL_5']), wire('3', ['h', 'ROW_5'], ['m', 'C01_FJ'])] };
    const w = canonicalBreadboardWires(proj);
    expect(w[0].from.pinId).toBe('ROW_5');
    expect(w[0].to.pinId).toBe('COL_5');
    expect(w[1].from.pinId).toBe('COL_5');
    expect(w[1].to.pinId).toBe('C05_AE');
    expect(w[2].from.pinId).toBe('C05_AE'); // half board's own alias still works
    expect(w[2].to.pinId).toBe('C01_FJ');
    expect(canonicalBreadboardPin('breadboard-half', 'COL_5')).toBe('COL_5');
    expect(canonicalBreadboardPin('breadboard-mini', 'ROW_5')).toBe('ROW_5');
    expect(canonicalBreadboardPin('resistor', 'COL_5')).toBe('COL_5');
  });
  it('the same project object comes back when nothing needs changing', () => {
    const proj = { components: [{ id: 'b', kind: 'breadboard-mini' }], wires: [wire('1', ['b', 'C05_AE'], ['b', 'C06_FJ'])] };
    expect(canonicalBreadboardProject(proj)).toBe(proj);
  });
  it("pin ids that are Object.prototype names stay as they are, and a kind named 'constructor' is not a breadboard", () => {
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
      const proj = { components: [{ id: 'b', kind: 'breadboard-mini' }], wires: [wire('1', ['b', id], ['b', 'C01_AE'])] };
      expect(canonicalBreadboardWires(proj)[0].from.pinId, id).toBe(id);
      expect(canonicalBreadboardProject(proj), id).toBe(proj);
    }
    expect(Object.keys(BB_LAYOUTS).sort()).toEqual(['breadboard-half', 'breadboard-mini']);
    const proj = { components: [{ id: 'b', kind: 'constructor' }], wires: [wire('1', ['b', 'COL_5'], ['b', 'COL_1'])] };
    expect(canonicalBreadboardProject(proj)).toBe(proj);
  });
});

describe('a project saved before the strips (fixture: 4 resistors chained through COL_1, 5, 10 and 15, 5 V in, GND out)', () => {
  const raw = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'saved-project-mini-breadboard-columns.json'), 'utf8'));
  // Node voltages MEASURED on develop ef3e1348 before this change (npx vitest run on the unmodified tree, the chain 1k+2k+1k+4k = 8k, 0.625 mA):
  // closed form agrees: 5, 5 - 0.625, 5 - 1.875, 5 - 2.5. They are literals on purpose: a later change in the solver must fail here, not move a baseline.
  const BEFORE: Record<string, number> = { 'v5:OUT': 5, 'r1:A': 5, 'r1:B': 4.375, 'r2:A': 4.375, 'r2:B': 3.125, 'r3:A': 3.125, 'r3:B': 2.5, 'r4:A': 2.5, 'r4:B': 0 };
  const volts = (p: any) => (run(p, 3).tel as any).nodeVoltages as Record<string, number>;

  it('the fixture is a real old file: it names COL_ pins and no strip id', () => {
    const txt = JSON.stringify(raw());
    expect(txt).toContain('"COL_1"'); expect(txt).toContain('"COL_5"'); expect(txt).toContain('"COL_10"'); expect(txt).toContain('"COL_15"');
    expect(txt).not.toMatch(/C\d\d_(AE|FJ)/);
  });
  it('opened through the loader: every wire end is on its strip, nothing else moved (ids, waypoints, the other end)', () => {
    const before = raw();
    const { project, diagnostics } = normalizeTcsProject(JSON.parse(JSON.stringify(before)));
    const want: Record<string, string> = { COL_1: 'C01_AE', COL_5: 'C05_AE', COL_10: 'C10_AE', COL_15: 'C15_AE' };
    expect(project.wires).toHaveLength(9);
    project.wires.forEach((w: any, i: number) => {
      const o = before.wires[i];
      expect(w.id).toBe(o.id);
      for (const end of ['from', 'to'] as const) {
        const e = o[end];
        expect(w[end].nodeId).toBe(e.nodeId);
        expect(w[end].pinId).toBe(e.nodeId === 'mini' ? want[e.pinId] : e.pinId);
      }
      expect(w.waypoints).toEqual(o.waypoints);
    });
    expect(project.wires[0].waypoints).toEqual([{ x: 150, y: 110 }]);
    expect(project.components).toHaveLength(before.components.length);
  });
  it('one diagnostic for each rewritten wire (8 wires touch the board), each names the wire, the old pin and the strip, and says the lower strip is separate', () => {
    const d = normalizeTcsProject(raw()).diagnostics.filter((x) => /mini breadboard/.test(x));
    expect(d).toHaveLength(8);
    for (const id of ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8']) expect(d.filter((x) => x.startsWith(`Wire "${id}" `)), id).toHaveLength(1);
    expect(d.some((x) => /^Wire "w1" was on pin COL_1 of the mini breadboard "mini"; it is now on strip C01_AE \(column 1, upper strip, rows a to e\)/.test(x))).toBe(true);
    expect(d.some((x) => /^Wire "w8" was on pin COL_15 .* C15_AE/.test(x))).toBe(true);
    for (const x of d) expect(x).toMatch(/lower strip C\d\d_FJ is a separate net now/);
    expect(normalizeTcsProject(raw()).diagnostics.filter((x) => /mini breadboard/.test(x) === false && /Wire "w9"/.test(x))).toHaveLength(0); // w9 (resistor to GND) is untouched
  });
  it('the solve after loading gives the voltages measured on base (literals)', () => {
    const v = volts(normalizeTcsProject(raw()).project);
    for (const [k, want] of Object.entries(BEFORE)) expect(v[k], k).toBeCloseTo(want, 6);
    expect(v['mini:C01_AE']).toBeCloseTo(5, 6);
    expect(v['mini:C05_AE']).toBeCloseTo(4.375, 6);
    expect(v['mini:C10_AE']).toBeCloseTo(3.125, 6);
    expect(v['mini:C15_AE']).toBeCloseTo(2.5, 6);
  });
  it('the solve of the OLD file, never loaded (an in-memory project that skipped the loader), gives the same voltages', () => {
    const v = volts(raw());
    for (const [k, want] of Object.entries(BEFORE)) expect(v[k], k).toBeCloseTo(want, 6);
  });
  it('the lower strips of the used columns are not on those nets', () => {
    const p = normalizeTcsProject(raw()).project as any;
    p.wires.push(wire('probe', ['mini', 'C05_FJ'], ['r4', 'A']));
    const v = volts(p);
    expect(v['r4:A']).toBeCloseTo(2.5, 3); // the probe wire joins C05_FJ to r4:A (2.5 V), it does not pull column 5's upper strip anywhere
    expect(v['mini:C05_AE']).toBeCloseTo(4.375, 6);
    expect(v['mini:C05_FJ']).toBeCloseTo(2.5, 3);
  });
  it('load, save, reload: a second load changes nothing and adds no notice, and a third is the same', () => {
    const one = normalizeTcsProject(raw());
    const two = normalizeTcsProject(JSON.parse(JSON.stringify(one.project)));
    const three = normalizeTcsProject(JSON.parse(JSON.stringify(two.project)));
    expect(two.diagnostics.filter((x) => /mini breadboard/.test(x))).toHaveLength(0);
    expect(three.diagnostics.filter((x) => /mini breadboard/.test(x))).toHaveLength(0);
    expect(JSON.stringify(three.project.wires)).toBe(JSON.stringify(one.project.wires));
  });
  it('a wire already on a strip id is left alone by the loader', () => {
    const r = raw();
    r.wires.push({ id: 'new', from: { nodeId: 'mini', pinId: 'C03_FJ' }, to: { nodeId: 'r1', pinId: 'B' } });
    const out = normalizeTcsProject(r);
    expect(out.project.wires[9]).toMatchObject({ id: 'new', from: { pinId: 'C03_FJ' } });
    expect(out.diagnostics.filter((x) => /mini breadboard/.test(x))).toHaveLength(8);
  });
});

describe('old pin ids in the nets and in the exports', () => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'bb', kind: 'breadboard-mini' }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }];
  const mk = (a: string, b: string) => circuit(comps, [wire('1', ['v', 'OUT'], ['bb', a]), wire('2', ['bb', b], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]);
  const legacy = mk('COL_5', 'C05_AE');
  const canon = mk('C05_AE', 'C05_AE');
  const other = mk('COL_5', 'C05_FJ');
  const noDates = (s: string) => s.split('\n').filter((l) => !/Exported|Generated|date|time/i.test(l)).join('\n');
  it('buildNets: COL_5 is C05_AE, and the lower strip of that column is a different net', () => {
    const nets = buildNets(legacy);
    expect(nets('v', 'OUT')).toBe(nets('r', 'A'));
    expect(nets('bb', 'COL_5')).toBe(nets('bb', 'C05_AE'));
    expect(nets('bb', 'COL_5')).not.toBe(nets('bb', 'C05_FJ'));
    const n2 = buildNets(other);
    expect(n2('v', 'OUT')).not.toBe(n2('r', 'A'));
  });
  it('SPICE netlist, KiCad netlist and schematic SVG with COL_5 are the same as with C05_AE, different from the lower strip, and never name COL_5', () => {
    expect(noDates(exportSpiceNetlist(legacy))).toBe(noDates(exportSpiceNetlist(canon)));
    expect(noDates(exportSpiceNetlist(legacy))).not.toBe(noDates(exportSpiceNetlist(other)));
    const k = exportKicadNetlist(legacy);
    expect(noDates(k)).toBe(noDates(exportKicadNetlist(canon)));
    expect(k).not.toContain('COL_5');
    expect(noDates(exportSchematicSvg(legacy))).toBe(noDates(exportSchematicSvg(canon)));
  });
});

describe('the drawing', () => {
  const draw = (kind?: string) => {
    const host = document.createElement('div'); document.body.appendChild(host);
    act(() => { createRoot(host).render(<BreadboardArt kind={kind} width={kind === 'breadboard-mini' ? BB_MINI_W : 408} height={kind === 'breadboard-mini' ? BB_MINI_H : 150} selected={false} />); });
    return host;
  };
  it('the mini board draws 170 holes (34 strips x 5), 5 numbers, no rails; the half board is as before', () => {
    const m = draw('breadboard-mini');
    expect(m.querySelectorAll('circle')).toHaveLength(170);
    expect([...m.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['1', '5', '10', '15', '17']);
    expect(m.querySelector('svg')!.getAttribute('aria-label')).toBe('Mini breadboard, 17 columns, 34 strips, no rails');
    const h = draw();
    expect(h.querySelector('svg')!.getAttribute('aria-label')).toBe('Half breadboard, 30 positions, 60 strips and 4 rails');
    expect([...h.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['+', '-', '+', '-', '1', '5', '10', '15', '20', '25', '30']);
    expect(h.querySelectorAll('circle').length).toBeGreaterThan(300);
  });
  it('every drawn hole column sits on a pin of the board (x and y match the pin list)', () => {
    const m = draw('breadboard-mini');
    const holes = [...m.querySelectorAll('circle')].map((c) => `${c.getAttribute('cx')},${c.getAttribute('cy')}`);
    for (const p of part.pins) expect(holes, p.id).toContain(`${p.x},${p.y}`);
  });
});
