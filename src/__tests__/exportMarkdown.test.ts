// The Markdown report exporter must not let imported project data (names, ids, labels, coordinates, custom definitions) add markup,
// event handlers, links or extra Markdown structure.
import { describe, expect, it } from 'vitest';
import { circuit, wire } from './golden/harness';
import { exportMarkdownReport } from '../services/exportService';
import { normalizeTcsProject } from '../services/exportService';
import { getComponentDefinition } from '../catalog/componentCatalog';

const EVIL_TEXT = 'Name <script>alert(1)</script> <img src=x onerror=alert(1)> [click](javascript:alert(1)) https://evil.example/a www.evil.example mail@evil.example\n# Injected heading\n- injected item\r| a | b |';

const base = () => circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'u', kind: 'led-bar-graph' }], [
  wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['u', 'A1']), wire('3', ['u', 'K1'], ['g', 'GND'])]) as any;

describe('Markdown report with hostile imported data', () => {
  const tel: any = { totalCurrentMa: 1, totalPowerMw: 2, faults: [] };
  const makeEvil = () => {
    const p = base();
    p.name = EVIL_TEXT;
    p.components.find((c: any) => c.id === 'r').label = EVIL_TEXT;
    p.components.find((c: any) => c.id === 'r').id = 'r';
    return p;
  };
  it('adds no raw HTML, links, headings, list items or table rows from user text', () => {
    const md = exportMarkdownReport(makeEvil(), tel);
    expect(md).not.toMatch(/<(?!\/?(?:br)\b)[a-z!\/]/i);
    expect(md).not.toMatch(/\]\(/);
    expect(md).not.toMatch(/:\/\//);
    expect(md).not.toMatch(/www\./i);
    expect(md).not.toMatch(/[^\s]@[^\s]/);
    // structure: exactly one H1, and the only H2s are the three fixed sections
    expect(md.split('\n').filter((l) => /^#\s/.test(l))).toHaveLength(1);
    expect(md.split('\n').filter((l) => /^##\s/.test(l))).toHaveLength(3);
    expect(md.split('\n').filter((l) => /^\s*\|/.test(l))).toEqual([]);
  });
  it('every component and board line stays one line', () => {
    const md = exportMarkdownReport(makeEvil(), tel);
    const comps = md.split('## Components')[1].split('\n').filter((l) => l.trim() !== '');
    expect(comps).toHaveLength(5);
    for (const l of comps.slice(1)) expect(l.startsWith('- ')).toBe(true);
  });
  it('custom definition and board strings are flattened and escaped too', () => {
    const p = base();
    const def: any = { ...getComponentDefinition('resistor', []), kind: 'evil-part', name: EVIL_TEXT, partNumber: EVIL_TEXT };
    p.components.push({ id: 'e', kind: 'evil-part', x: 1, y: 1, props: {} });
    const md = exportMarkdownReport(p, tel, [], [def]);
    expect(md).not.toMatch(/<script|<img|\]\(|:\/\/|www\./i);
    expect(md.split('\n').filter((l) => /^#{1,6}\s/.test(l)).length).toBe(4);
  });
});
