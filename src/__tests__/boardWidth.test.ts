import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { boardCardWidth, DIE_BOX_PX, DIE_CLEAR_PX, PIN_LABEL_CHAR_PX, PIN_LABEL_MAX_CHARS, PIN_LABEL_OFFSET, PIN_LABEL_PX } from '../canvas/boardWidth';
import { pinLabelStyle } from '../canvas/pinLabel';

const shown = (l: string) => Math.ceil(Math.min(l.length, PIN_LABEL_MAX_CHARS) * PIN_LABEL_CHAR_PX);

describe('board pin labels are readable and do not collide', () => {
  it('pin labels are at least 11px', () => {
    expect(PIN_LABEL_PX).toBeGreaterThanOrEqual(11);
    expect(pinLabelStyle('left').fontSize).toBe(PIN_LABEL_PX);
    expect(pinLabelStyle('right').fontSize).toBe(PIN_LABEL_PX);
  });
  it('a long label is cut with an ellipsis instead of running over the board', () => {
    const s = pinLabelStyle('left');
    expect(s.overflow).toBe('hidden');
    expect(s.textOverflow).toBe('ellipsis');
    expect(typeof s.maxWidth).toBe('number');
  });
  it('every board is at least as wide as the catalog says', () => {
    for (const b of MCU_CATALOG) expect(boardCardWidth(b)).toBeGreaterThanOrEqual(b.width);
  });
  it.each(MCU_CATALOG.map((b) => [b.kind, b] as const))('%s: left labels, right labels and the die box fit side by side', (_k, b) => {
    const w = boardCardWidth(b);
    const left = Math.max(0, ...b.pins.filter((p) => p.side === 'left').map((p) => shown(p.label) + PIN_LABEL_OFFSET));
    const right = Math.max(0, ...b.pins.filter((p) => p.side !== 'left').map((p) => shown(p.label) + PIN_LABEL_OFFSET));
    const middle = b.isBareMcu ? 0 : DIE_BOX_PX + 2 * DIE_CLEAR_PX;
    expect(left + right + middle).toBeLessThanOrEqual(w);
  });
  it('no board is absurdly wide (cap keeps the widest under 400px)', () => {
    for (const b of MCU_CATALOG) expect(boardCardWidth(b)).toBeLessThan(400);
  });
  it('the canvas and the SVG export both use boardCardWidth for boards', () => {
    const canvas = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'CircuitCanvas.tsx'), 'utf8');
    const exp = fs.readFileSync(path.resolve(__dirname, '..', 'services', 'exportService.ts'), 'utf8');
    expect((canvas.match(/boardCardWidth\(def\)/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(exp).toMatch(/boardCardWidth\(def\)/);
  });
  it('generic small part cards keep their text inside: narrow padding, one-line part number, name clamped to 2 lines', () => {
    const canvas = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'CircuitCanvas.tsx'), 'utf8');
    const i = canvas.indexOf('// Generic crisp module');
    const block = canvas.slice(i, i + 2200);
    expect(block).toMatch(/padding: '4px 6px'/);
    expect(block).not.toMatch(/padding: '6px 16px'/);
    expect(block).toMatch(/WebkitLineClamp: 2/);
    expect(block).toMatch(/textOverflow: 'ellipsis'/);
    expect(block).toMatch(/title=\{def\.name\}/);
  });
});
