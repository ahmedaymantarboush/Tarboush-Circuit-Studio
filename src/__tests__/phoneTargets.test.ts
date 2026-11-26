import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// On phones every control inside a panel must be at least 44px tall (measured in a browser at 320 and 390px: the seed box was 28px, AI panel fields 30px).
const css = readFileSync('src/index.css', 'utf8');
describe('phone tap targets in panels', () => {
  it('index.css makes panel fields at least 44px tall on small screens', () => {
    const m = /@media \(max-width: 640px\) \{\s*\/\* panel tap targets \*\/([\s\S]*?)\n\}/.exec(css);
    expect(m, 'media block missing').not.toBeNull();
    const block = m![1];
    const rules = [...block.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((r) => ({ sel: r[1].trim(), decl: r[2] }));
    for (const sel of ['.modal-card select', '.modal-card textarea', '.modal-card input:not([type=checkbox]):not([type=radio]):not([type=range])', '.modal-card input[type=range]']) {
      const rule = rules.find((r) => r.sel === sel);
      expect(rule, `own rule for ${sel}`).toBeDefined();
      expect(rule!.decl, sel).toMatch(/min-height:\s*44px/);
    }
  });
  it('the noise seed box does not rely on the global rule alone', () => {
    expect(readFileSync('src/components/NoisePanel.tsx', 'utf8')).toMatch(/minHeight: 44/);
  });
});

describe('radio panel rows wrap on a phone', () => {
  const src = readFileSync('src/components/RadioPanel.tsx', 'utf8');
  it('networks and packets are wrapping rows, not fixed-width tables (a long network name pushed the table 100px past a 320px screen)', () => {
    expect(src).not.toMatch(/<table/);
    expect(src).toMatch(/const rowStyle[^;]*flexWrap: 'wrap'[^;]*overflowWrap: 'anywhere'/);
  });
});
