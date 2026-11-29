import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { contrastRatio, partCardInk } from '../canvas/boardInk';

type RGB = [number, number, number];
const hex = (h: string): RGB => [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16)) as RGB;
/** Colour the browser paints for a CSS colour on a body: #rrggbb, or rgba(255,255,255,a) blended over the body. */
const painted = (css: string, body: RGB): RGB => {
  const m = /^rgba\(255,255,255,([0-9.]+)\)$/.exec(css);
  if (!m) return hex(css);
  const a = Number(m[1]);
  return body.map((c) => 255 * a + c * (1 - a)) as RGB;
};

describe('part card text reads at 4.5:1 on every part body colour', () => {
  // The Pure Analog page showed white "CAP-MLCC-100nF" on the amber ceramic capacitor body (#d97706): 3.19:1.
  it('the amber ceramic capacitor no longer gets white text', () => {
    expect(contrastRatio([255, 255, 255], hex('#d97706'))).toBeLessThan(4.5);
    const k = partCardInk('#d97706');
    expect(contrastRatio(painted(k.ink, hex('#d97706')), hex('#d97706'))).toBeGreaterThanOrEqual(4.5);
  });
  it('keeps white on dark bodies', () => {
    expect(partCardInk('#0f172a').ink).toBe('#ffffff');
    expect(partCardInk('#1d4ed8').ink).toBe('#ffffff');
  });
  const colours = [...new Set((COMPONENT_CATALOG as Array<{ bodyColor: string }>).map((c) => c.bodyColor).filter((c) => /^#[0-9a-f]{6}$/i.test(c)))];
  it('catalog has body colours to check', () => expect(colours.length).toBeGreaterThan(20));
  it.each(colours)('body %s: title and second line both reach 4.5:1', (c) => {
    const body = hex(c);
    const k = partCardInk(c);
    expect(contrastRatio(painted(k.ink, body), body)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(painted(k.muted, body), body)).toBeGreaterThanOrEqual(4.5);
  });
  it('an unparsable colour falls back to white text', () => expect(partCardInk('rebeccapurple').ink).toBe('#ffffff'));
  it('the generic part card uses partCardInk, not fixed white', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'CircuitCanvas.tsx'), 'utf8');
    const block = src.slice(src.indexOf('// Generic crisp module'), src.indexOf('// Generic crisp module') + 2200);
    expect(block).toMatch(/partCardInk\(def\.bodyColor\)/);
    expect(block).toMatch(/color: cardInk\.ink/);
    expect(block).toMatch(/color: cardInk\.muted/);
    expect(block).not.toMatch(/color: '#fff'/);
    expect(block).not.toMatch(/rgba\(255,255,255,0\.72\)', marginTop/);
  });
});
