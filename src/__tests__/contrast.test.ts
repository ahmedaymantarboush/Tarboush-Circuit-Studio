import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// WCAG contrast contract for the colour tokens in index.css (dark :root, light theme, and the .dark-surface panes).
const css = fs.readFileSync(path.resolve(__dirname, '..', 'index.css'), 'utf8');
function block(selector: string): Record<string, string> {
  const re = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const m = re.exec(css);
  const out: Record<string, string> = {};
  if (!m) return out;
  for (const d of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) out[d[1]] = d[2].trim();
  return out;
}
const root = block(':root');
const light = { ...root, ...block("[data-theme='light']") };
const darkSurface = { ...root, ...block('.dark-surface') };

type RGB = [number, number, number];
const hex = (h: string): RGB => { const v = h.replace('#', ''); const f = v.length === 3 ? v.split('').map((c) => c + c).join('') : v; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as RGB; };
const lum = ([r, g, b]: RGB) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (fg: RGB, a: number, bg: RGB): RGB => [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)) as RGB;
const tok = (t: Record<string, string>, name: string): RGB => { const v = t[name]; if (!v) throw new Error(`token ${name} missing`); return hex(v); };

const CHIPS: Record<string, { rgb: RGB; alpha: number }> = {
  orange: { rgb: [232, 119, 46], alpha: 0.14 }, green: { rgb: [34, 197, 94], alpha: 0.14 }, amber: { rgb: [245, 158, 11], alpha: 0.14 },
  red: { rgb: [239, 68, 68], alpha: 0.14 }, purple: { rgb: [168, 85, 247], alpha: 0.14 },
};

for (const [name, t] of [['dark', root], ['light', light]] as const) {
  describe(`contrast tokens: ${name} theme`, () => {
    for (const bg of ['--bg-deep', '--bg-panel', '--bg-elevated']) {
      for (const fg of ['--text-main', '--text-muted']) {
        it(`${fg} on ${bg} is at least 4.5:1`, () => expect(ratio(tok(t, fg), tok(t, bg))).toBeGreaterThanOrEqual(4.5));
      }
      it(`--accent-text on ${bg} is at least 4.5:1`, () => expect(ratio(tok(t, '--accent-text'), tok(t, bg))).toBeGreaterThanOrEqual(4.5));
    }
    for (const [chip, { rgb, alpha }] of Object.entries(CHIPS)) {
      it(`chip ${chip}: text on its tinted background is at least 4.5:1`, () => {
        for (const bg of ['--bg-panel', '--bg-elevated', '--bg-deep']) {
          expect(ratio(tok(t, `--chip-${chip}-fg`), over(rgb, alpha, tok(t, bg))), bg).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
    it('warning button text is at least 4.5:1 on its tint', () => {
      for (const bg of ['--bg-panel', '--bg-elevated', '--bg-deep']) {
        expect(ratio(tok(t, '--warning-fg'), over([245, 158, 11], 0.16, tok(t, bg))), bg).toBeGreaterThanOrEqual(4.5);
      }
    });
    it('inputs and selects use a themed background with readable text', () => {
      expect(ratio(tok(t, '--text-main'), tok(t, '--input-bg'))).toBeGreaterThanOrEqual(7);
    });
    it('tab, separator and status text colours are readable', () => {
      expect(ratio(tok(t, '--text-faint'), tok(t, '--bg-panel'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(tok(t, '--text-faint'), tok(t, '--bg-deep'))).toBeGreaterThanOrEqual(4.5);
    });
  });
}

describe('dark panes (code editor, terminals) stay readable inside the light theme', () => {
  it('.dark-surface re-declares the dark text tokens', () => {
    const ds = block('.dark-surface');
    for (const n of ['--text-main', '--text-muted', '--text-faint', '--accent-text', '--border']) expect(ds[n], n).toBeTruthy();
  });
  it('text tokens on the pane backgrounds are at least 4.5:1', () => {
    for (const pane of ['#05080f', '#0a0f1a', '#060a12', '#0c1220']) {
      for (const fg of ['--text-main', '--text-muted', '--text-faint', '--accent-text']) {
        expect(ratio(tok(darkSurface, fg), hex(pane)), `${fg} on ${pane}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('code gutter and comment colours are at least 4.5:1 on the editor panes and the active-line tint', async () => {
    const { CODE_COLORS } = await import('../components/codeColors');
    for (const pane of ['#05080f', '#0a0f1a', '#060a12', '#0c1220']) {
      for (const c of [CODE_COLORS.comment, CODE_COLORS.gutter]) expect(ratio(hex(c), hex(pane)), `${c} on ${pane}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(hex(CODE_COLORS.comment), over([251, 191, 36], 0.12, hex('#0a0f1a')))).toBeGreaterThanOrEqual(4.5);
  });
});
