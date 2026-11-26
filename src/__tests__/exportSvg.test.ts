// The SVG exporter must not let imported project data (names, ids, labels, coordinates, custom definitions) add markup,
// event handlers, links or extra Markdown structure.
import { describe, expect, it } from 'vitest';
import { circuit, wire } from './golden/harness';
import { exportSchematicSvg } from '../services/exportService';
import { normalizeTcsProject } from '../services/exportService';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const QUOTE = '1" onload="alert(1)" x="';
const EVIL_TEXT = 'Name <script>alert(1)</script> <img src=x onerror=alert(1)> [click](javascript:alert(1)) https://evil.example/a www.evil.example mail@evil.example\n# Injected heading\n- injected item\r| a | b |';

const base = () => circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'u', kind: 'led-bar-graph' }], [
  wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['u', 'A1']), wire('3', ['u', 'K1'], ['g', 'GND'])]) as any;

const ALLOWED = new Set(['svg', 'g', 'rect', 'circle', 'path', 'text']);
/** Parses the output as XML (a parse error fails), then checks every element and attribute. */
const inspectSvg = (svg: string) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  expect(doc.documentElement.tagName).toBe('svg');
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    expect(ALLOWED.has(el.tagName)).toBe(true);
    for (const a of Array.from(el.attributes)) {
      expect(a.name).not.toMatch(/^on/i);
      expect(a.name).not.toMatch(/href/i);
      expect(a.value).not.toMatch(/javascript:/i);
    }
    for (const n of ['x', 'y', 'cx', 'cy', 'r', 'width', 'height']) {
      const v = el.getAttribute(n);
      if (v !== null && v !== '100%') expect(Math.abs(Number(v))).toBeLessThanOrEqual(400000 + 1);
      if (v !== null && v !== '100%') expect(Number.isFinite(Number(v))).toBe(true);
    }
    if (el.tagName === 'text') expect(el.children).toHaveLength(0);
  }
  return doc;
};

describe('SVG export with hostile imported data', () => {
  it('a component x holding a quote and onload does not add an attribute', () => {
    const p = base();
    p.components.find((c: any) => c.id === 'u').x = QUOTE;
    p.components.find((c: any) => c.id === 'r').y = QUOTE;
    const svg = exportSchematicSvg(p);
    inspectSvg(svg);
  });
  it('board x/y and non-finite or huge coordinates become bounded finite numbers', () => {
    const p = base();
    const u = p.components.find((c: any) => c.id === 'u');
    u.x = Infinity; u.y = 1e300;
    p.components.find((c: any) => c.id === 'r').x = NaN;
    const svg = exportSchematicSvg(p);
    expect(svg).not.toMatch(/NaN|Infinity|\d+e\+\d+/);
    const w = Number(svg.match(/<svg[^>]* width="([^"]+)"/)![1]);
    const h = Number(svg.match(/<svg[^>]* height="([^"]+)"/)![1]);
    expect(Number.isFinite(w) && w <= 100000 && Number.isFinite(h) && h <= 100000).toBe(true);
    inspectSvg(svg);
  });
  const svgSize = (svg: string) => [Number(svg.match(/<svg[^>]* width="([^"]+)"/)![1]), Number(svg.match(/<svg[^>]* height="([^"]+)"/)![1])];
  it('canvas size: a board at the +-100000 limit sets the canvas to x + width + 60 exactly; one unit past the limit falls back to 0 (never clipped, never raw)', () => {
    const p = base();
    p.boards = [{ id: 'b1', boardKind: 'arduino-uno', x: 0, y: 0, languageMode: 'cpp' }];
    const def = getBoardDefinition(p.boards[0].boardKind);
    p.boards[0].x = 100000; p.boards[0].y = 100000;
    expect(svgSize(exportSchematicSvg(p))).toEqual([Math.round(100000 + def.width + 60), Math.round(100000 + def.height + 60)]);
    p.boards[0].x = 100001; p.boards[0].y = 100001;
    expect(svgSize(exportSchematicSvg(p))).toEqual([Math.max(820, Math.round(def.width + 60)), Math.max(560, Math.round(def.height + 60))]);
  });
  it('canvas size: with every imported number at the limit, the canvas stays far below SVG_CANVAS_MAX (400000), so the clamp cannot silently cut a drawing', () => {
    const p = base();
    p.boards = [{ id: 'b1', boardKind: 'arduino-uno', x: 0, y: 0, languageMode: 'cpp' }];
    p.boards[0].x = 100000; p.boards[0].y = 100000;
    for (const c of p.components) { c.x = 100000; c.y = 100000; }
    const [w, h] = svgSize(exportSchematicSvg(p));
    expect(w).toBeLessThan(400000);
    expect(h).toBeLessThan(400000);
    const def = getBoardDefinition('arduino-uno');
    expect(w).toBe(Math.round(100000 + def.width + 60));
    expect(h).toBe(Math.round(100000 + def.height + 60));
  });
  it('canvas size: the largest reachable canvas (board at 100000 with a custom 100000 wide and tall definition) is 200060, below the 400000 clamp', () => {
    const p = base();
    p.boards = [{ id: 'b1', boardKind: 'huge-board', x: 100000, y: 100000, languageMode: 'cpp' }];
    const huge = { ...getBoardDefinition('arduino-uno'), kind: 'huge-board', width: 100000, height: 100000 } as any;
    expect(svgSize(exportSchematicSvg(p, [huge]))).toEqual([200060, 200060]);
  });
  it('canvas size, component branch: a component at the +-100000 limit sets the canvas to x + width + 60 and y + height + 60 exactly', () => {
    const p = base();
    const r = p.components.find((c: any) => c.id === 'r');
    r.x = 100000; r.y = 100000;
    const def = getComponentDefinition('resistor');
    expect(svgSize(exportSchematicSvg(p))).toEqual([Math.round(100000 + def.width + 60), Math.round(100000 + def.height + 60)]);
  });
  it('custom definitions with hostile size, pin offset, colours and names emit only escaped, numeric attributes', () => {
    const p = base();
    const def: any = { ...getComponentDefinition('resistor', []), kind: 'evil-part', name: EVIL_TEXT, partNumber: EVIL_TEXT, width: QUOTE, height: '9" onclick="x', bodyColor: QUOTE, pins: [{ id: 'A', label: 'A', side: 'left', offset: QUOTE }, { id: 'B', label: 'B', side: 'bottom', offset: Infinity }] };
    p.components.push({ id: 'e', kind: 'evil-part', x: 10, y: 10, props: {}, label: EVIL_TEXT });
    const svg = exportSchematicSvg(p, [], [def]);
    inspectSvg(svg);
  });
  it('project name, labels, wire colours, and board language mode are escaped as text or attribute values', () => {
    const p = base();
    p.name = EVIL_TEXT;
    p.components.find((c: any) => c.id === 'r').label = EVIL_TEXT;
    p.wires[0].color = QUOTE;
    const svg = exportSchematicSvg(p);
    inspectSvg(svg);
    expect(svg).not.toMatch(/<img|<script/i);
  });
  it('a project loaded through the importer and exported is clean', () => {
    const raw: any = JSON.parse(JSON.stringify(base()));
    raw.components[3].x = QUOTE;
    const { project } = normalizeTcsProject(raw);
    inspectSvg(exportSchematicSvg(project));
  });  it('a hostile custom BOARD (size, pin offsets, colours, names, language mode) emits only escaped, bounded values and parses', () => {
    const p = base();
    const real: any = getBoardDefinition('esp32-devkit-v1', []);
    const def: any = { ...real, kind: 'evil-board', name: EVIL_TEXT, shortName: EVIL_TEXT, width: QUOTE, height: Infinity, bodyColor: QUOTE, accentColor: '"/><script>alert(1)</script>', pins: [{ id: 'P1', label: 'P1', side: 'left', offset: QUOTE, type: 'gpio' }, { id: 'P2', label: 'P2', side: 'top', offset: 1e300, type: 'gpio' }] };
    p.boards = [{ id: 'b1', boardKind: 'evil-board', x: QUOTE, y: -Infinity, languageMode: '"><script>alert(1)</script>' }];
    const svg = exportSchematicSvg(p, [def], []);
    const doc = inspectSvg(svg);
    expect(doc.querySelectorAll('script')).toHaveLength(0);
  });
});
