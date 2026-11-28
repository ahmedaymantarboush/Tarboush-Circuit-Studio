import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Minimum readable text size for the app UI (HTML text, CSS and inline styles). SVG drawing text
// (part art, schematic symbols, canvas wire chips, scope plot labels) scales with canvas zoom and is not covered.
const MIN_PX = 11;
const root = path.resolve(__dirname, '..');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'parts' ? [] : walk(p);
    return /\.(css|tsx)$/.test(e.name) ? [p] : [];
  });
const SVG_ART = new Set(['CircuitCanvas.tsx', 'PartArt.tsx', 'SchematicSymbol.tsx']);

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
        for (const m of line.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) if (Number(m[1]) < MIN_PX) bad.push(`${path.relative(root, f)}:${i + 1} ${m[0]}`);
        for (const m of line.matchAll(/fontSize:\s*['"]?(\d+(?:\.\d+)?)(?:px)?['"]?\s*[,}\n]/g)) if (Number(m[1]) < MIN_PX) bad.push(`${path.relative(root, f)}:${i + 1} ${m[0].trim()}`);
        if (/fontSize:\s*['"]?(\d+(?:\.\d+)?)(?:px)?['"]?\s*$/.test(line)) { const n = Number(line.match(/fontSize:\s*['"]?(\d+(?:\.\d+)?)/)![1]); if (n < MIN_PX) bad.push(`${path.relative(root, f)}:${i + 1} ${line.trim()}`); }
      });
    }
    expect(bad).toEqual([]);
  });
});
