import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Minimum readable text size for the app UI (HTML text, CSS and inline styles, in .css, .tsx and .ts files).
// Not covered by the scan below: the SVG text in CircuitCanvas.tsx, because it is a zoom-scaled layer. The inline fontSize of the HTML board and part cards in CircuitCanvas.tsx is checked by its own test further down. PartArt, SchematicSymbol, WireValueChips, src/canvas and src/parts (canvas/SVG art)
// are excluded for the same reason. rem and em are converted at the 16px browser default (em is approximate).
const MIN_PX = 11;
const root = path.resolve(__dirname, '..');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'parts' || e.name === 'canvas' ? [] : walk(p);
    return /\.(css|tsx?)$/.test(e.name) && !/\.d\.ts$/.test(e.name) ? [p] : [];
  });
const toPx = (n: string, unit?: string) => Number(n) * (unit === 'rem' || unit === 'em' ? 16 : 1);
const SVG_ART = new Set(['CircuitCanvas.tsx', 'PartArt.tsx', 'SchematicSymbol.tsx', 'WireValueChips.tsx']);

describe('minimum UI font size', () => {
  const files = walk(root).filter((f) => !SVG_ART.has(path.basename(f)));
  it('scans the real source tree (guards against an empty file list)', () => {
    expect(files.some((f) => f.endsWith('index.css'))).toBe(true);
    expect(files.some((f) => f.endsWith(path.join('components', 'AiAgentPanel.tsx')))).toBe(true);
  });
  it(`no CSS font-size and no inline style fontSize below ${MIN_PX}px`, () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const lines = src.split('\n');
      lines.forEach((line, i) => {
        for (const m of line.matchAll(/(?:font-size|fontSize)\s*:\s*\{?\s*['"]?(\d*\.?\d+)\s*(px|rem|em)?(?![\w%])/g)) {
          if (m[2] === undefined && !/fontSize/.test(m[0])) continue;
          if (toPx(m[1], m[2]) < MIN_PX) bad.push(`${path.relative(root, f)}:${i + 1} ${m[0].trim()}`);
        }
        for (const m of line.matchAll(/\bfont:\s*(?:[\w-]+\s+)*?(\d*\.?\d+)(px|rem|em)\b/g)) if (toPx(m[1], m[2]) < MIN_PX) bad.push(`${path.relative(root, f)}:${i + 1} ${m[0].trim()}`);
      });
    }
    expect(bad).toEqual([]);
  });
  it(`fixed-size SVG text on the marketing pages (no viewBox scaling) is at least ${MIN_PX}px`, () => {
    const bad: string[] = [];
    for (const f of walk(path.join(root, 'pages'))) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/fontSize=\{?['"]?(\d+(?:\.\d+)?)/g)) if (Number(m[1]) < MIN_PX) bad.push(`${path.relative(root, f)}:${i + 1} ${m[0]}`);
      });
    }
    expect(bad).toEqual([]);
  });
  it(`the board and part cards in CircuitCanvas.tsx (HTML text in the canvas layer) use inline fontSize of at least ${MIN_PX}px`, () => {
    // The canvas scales with zoom, so the size is the size at 100%. SVG attribute sizes (fontSize={n}) are not scanned here.
    const src = fs.readFileSync(path.join(root, 'components', 'CircuitCanvas.tsx'), 'utf8');
    expect(src.length).toBeGreaterThan(1000);
    const bad: string[] = [];
    src.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/fontSize\s*:\s*(\d*\.?\d+)(?![\d.])/g)) if (Number(m[1]) < MIN_PX) bad.push(`CircuitCanvas.tsx:${i + 1} ${m[0]}`);
    });
    expect(bad).toEqual([]);
  });
});
