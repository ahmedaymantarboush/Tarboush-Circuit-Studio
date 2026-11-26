// The SVG exporter must not let imported project data (names, ids, labels, coordinates, custom definitions) add markup,
// event handlers, links or extra Markdown structure.
import { describe, expect, it } from 'vitest';
import { circuit, wire } from './golden/harness';
import { exportSchematicSvg } from '../services/exportService';
import { normalizeTcsProject } from '../services/exportService';
import { getComponentDefinition } from '../catalog/componentCatalog';

const QUOTE = '1" onload="alert(1)" x="';
const EVIL_TEXT = 'Name <script>alert(1)</script> <img src=x onerror=alert(1)> [click](javascript:alert(1)) https://evil.example/a www.evil.example mail@evil.example\n# Injected heading\n- injected item\r| a | b |';

const base = () => circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'u', kind: 'led-bar-graph' }], [
  wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['u', 'A1']), wire('3', ['u', 'K1'], ['g', 'GND'])]) as any;

/** Minimal XML check without a parser dependency: every tag, its attributes, and no forbidden constructs. */
const inspectSvg = (svg: string) => {
  expect(svg).not.toMatch(/<script|<foreignObject|<iframe|<object|<embed|<style|<image|<a[\s>]|<!\[CDATA|<!ENTITY|<!DOCTYPE/i);
  const tags = svg.match(/<[^>]+>/g) ?? [];
  for (const t of tags) {
    // attribute names must be plain, and none may be an event handler or href
    const names = [...t.replace(/="[^"]*"/g, '=V').matchAll(/\s([^\s=/>]+)=/g)].map((m) => m[1]);
    for (const n of names) {
      expect(n).toMatch(/^[A-Za-z-]+(:[a-z]+)?$/);
      expect(n).not.toMatch(/^on/i);
      expect(n).not.toMatch(/href/i);
    }
    // every attribute value is double-quoted with no raw quote inside
    const stripped = t.replace(/="[^"<>]*"/g, '=V');
    expect(stripped).not.toMatch(/["']/);
  }
  // text content has no raw angle brackets or ampersands that are not entities
  expect(svg.replace(/<[^>]+>/g, '')).not.toMatch(/[<>]|&(?!(amp|lt|gt|quot|apos|#\d+);)/);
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
  });
});

