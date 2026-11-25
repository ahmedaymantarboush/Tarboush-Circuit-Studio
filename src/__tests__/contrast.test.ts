import { describe, expect, it } from 'vitest';
import { pinLabelStyle } from '../canvas/pinLabel';
import { DARK_INK, DARK_INK_MUTED, isLightBody } from '../canvas/boardInk';
import fs from 'node:fs';
import path from 'node:path';

// WCAG contrast contract for the colour tokens in index.css (dark :root and the light theme). Code panes follow the theme too.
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

const SYN = ['--syn-text', '--syn-keyword', '--syn-string', '--syn-number', '--syn-preproc', '--syn-comment', '--syn-gutter', '--syn-ok', '--syn-warn', '--syn-err', '--ch-1', '--ch-2', '--ch-3', '--ch-4'];
for (const [name, t] of [['dark', root], ['light', light]] as const) {
  describe(`code and terminal panes follow the ${name} theme`, () => {
    it('defines the pane backgrounds and every syntax colour', () => {
      for (const n of ['--code-bg', '--code-bg-alt', '--code-line', ...SYN]) expect(t[n], n).toBeTruthy();
    });
    it('every syntax colour is at least 4.5:1 on both pane backgrounds', () => {
      for (const bg of ['--code-bg', '--code-bg-alt']) for (const n of SYN) {
        expect(ratio(tok(t, n), tok(t, bg)), `${n} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it('comments, numbers and gutter stay readable on the active-line highlight', () => {
      const line = tok(t, '--code-line');
      for (const n of SYN) expect(ratio(tok(t, n), line), `${n} on active line`).toBeGreaterThanOrEqual(4.5);
    });
    it('the pane is really ' + name + ' (not the other theme)', () => {
      const l = lum(tok(t, '--code-bg'));
      if (name === 'dark') expect(l).toBeLessThan(0.05); else expect(l).toBeGreaterThan(0.8);
    });
  });
}

describe('one theme at a time', () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (f !== '__tests__') walk(p); } else if (/\.(tsx|css)$/.test(f)) files.push(p); } };
  walk(path.join(__dirname, '..'));
  it('no .dark-surface escape hatch remains', () => {
    for (const f of files) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/dark-surface/);
  });
  it('no component hard-codes the old always-dark pane backgrounds', () => {
    for (const f of files.filter((x) => x.endsWith('.tsx'))) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/#05080f|#060a12|#0a0f1a|#0c1220/i);
  });
});

describe('board art follows the theme', () => {
  const colors = new Set<string>();
  const walk = (d: string) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (f !== '__tests__') walk(p); } else if (/\.tsx?$/.test(f)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/bodyColor:\s*'(#[0-9a-fA-F]{6})'/g)) colors.add(m[1]); } };
  walk(path.join(__dirname, '..'));
  it('finds the board body colours', () => { expect(colors.size).toBeGreaterThan(3); });
  it('light theme: ink is readable on every board body tinted 12% over white', () => {
    for (const c of colors) {
      const bg = over(hex(c), 0.12, [255, 255, 255]);
      const ink = isLightBody(c) ? [hex(DARK_INK), hex(DARK_INK_MUTED)] : [tok(light, '--board-ink'), tok(light, '--board-ink-muted')];
      for (const f of ink) expect(ratio(f, bg), `ink on ${c}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('dark theme: ink is readable on every board body', () => {
    for (const c of colors) {
      const ink = isLightBody(c) ? [hex(DARK_INK), hex(DARK_INK_MUTED)] : [tok(root, '--board-ink'), tok(root, '--board-ink-muted')];
      for (const f of ink) expect(ratio(f, hex(c)), `ink on ${c}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the board card uses the themed surface, not a fixed dark colour', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'CircuitCanvas.tsx'), 'utf8');
    expect(src).toMatch(/className="board-card"/);
    expect(css).toMatch(/\.board-card\s*\{/);
    expect(css).toMatch(/\[data-theme='light'\]\s+\.board-card/);
  });
});

describe('board pin labels follow the board ink', () => {
  it('pin label colour is a theme token, never a fixed light colour', () => {
    expect(pinLabelStyle('left').color).toBe('var(--board-ink)');
    expect(pinLabelStyle('right').color).toBe('var(--board-ink)');
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'canvas', 'pinLabel.ts'), 'utf8');
    expect(src).not.toMatch(/rgba?\(|#[0-9a-fA-F]{3,6}/);
  });
  it('pin labels are readable on every board body in both themes', () => {
    const colors: string[] = [];
    const walk = (d: string) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) { if (f !== '__tests__') walk(p); } else if (/\.tsx?$/.test(f)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/bodyColor:\s*'(#[0-9a-fA-F]{6})'/g)) colors.push(m[1]); } };
    walk(path.join(__dirname, '..'));
    for (const c of colors) {
      const lightBg = over(hex(c), 0.12, [255, 255, 255]);
      const ink = (theme: Record<string, string>) => (isLightBody(c) ? hex(DARK_INK) : tok(theme, '--board-ink'));
      expect(ratio(ink(light), lightBg), `light ${c}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(ink(root), hex(c)), `dark ${c}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('schematic symbols follow the theme', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'SchematicSymbol.tsx'), 'utf8');
  it('SchematicSymbol has no fixed colours, only theme tokens', () => {
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(src).not.toMatch(/rgba?\(/);
    expect(src).toMatch(/var\(--sym-ink\)/);
  });
  for (const [name, t, canvas] of [['dark', root, '--canvas-bg'], ['light', light, '--canvas-bg']] as const) {
    it(`${name}: symbol lines, labels and body text are readable`, () => {
      const bg = tok(t, canvas);
      const body = tok(t, '--sym-body');
      expect(ratio(tok(t, '--sym-ink'), bg), 'ink on canvas').toBeGreaterThanOrEqual(4.5);
      expect(ratio(tok(t, '--sym-ink-muted'), bg), 'muted on canvas').toBeGreaterThanOrEqual(4.5);
      expect(ratio(tok(t, '--sym-ink'), body), 'ink on body').toBeGreaterThanOrEqual(4.5);
      expect(ratio(tok(t, '--sym-accent'), body), 'accent on body').toBeGreaterThanOrEqual(4.5);
      expect(ratio(tok(t, '--sym-body'), bg), 'body vs canvas').toBeGreaterThanOrEqual(1.05);
    });
  }
});
