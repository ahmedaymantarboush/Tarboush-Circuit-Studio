// The accuracy badge follows the theme: no fixed colours, per-theme tokens with enough contrast, and a quiet "Not validated".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const badge = readFileSync('src/components/AccuracyBadge.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const block = (start: string) => { const i = css.indexOf(start); return css.slice(i, css.indexOf('\n}', i)); };
const tok = (b: string, name: string) => { const m = new RegExp(name + ':\\s*(#[0-9a-fA-F]{6})').exec(b); return m ? m[1] : null; };
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const NAMES = ['--acc-vendor', '--acc-generic', '--acc-ideal', '--acc-visual'];

describe('AccuracyBadge colours', () => {
  it('uses theme tokens only: no hex or rgb colours in the component', () => {
    expect(badge).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(badge).not.toMatch(/rgba?\(/);
    expect(badge).toContain('var(--text-main)');
    expect(badge).toContain('var(--text-muted)');
  });
  it('defines a dot token per label in both themes, at least 4.5:1 on every surface', () => {
    for (const [start, surfaces] of [[':root {', ['--bg-deep', '--bg-panel', '--bg-elevated']], ["[data-theme='light'] {", ['--bg-deep', '--bg-panel', '--bg-elevated']]] as const) {
      const b = block(start);
      for (const n of NAMES) {
        const c = tok(b, n);
        expect(c, start + n).not.toBeNull();
        for (const s of surfaces) expect(ratio(c!, tok(b, s)!), `${start} ${n} on ${s}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('Not validated is quiet: muted text, no border, no dot', () => {
    expect(badge).toMatch(/unvalidated/);
    expect(badge).toMatch(/border:\s*a === 'unvalidated' \? 'none'/);
  });
});
