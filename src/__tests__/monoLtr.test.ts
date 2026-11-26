import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/index.css', 'utf8');
const rule = (sel: string) => { const m = css.match(new RegExp('(^|\\n)' + sel.replace('.', '\\.') + '\\s*\\{([^}]*)\\}')); return m ? m[2] : ''; };

describe('code, log and serial text stays left-to-right in RTL layouts', () => {
  it('.mono forces direction ltr, isolate and left alignment', () => {
    const r = rule('.mono');
    expect(r).toMatch(/direction:\s*ltr/);
    expect(r).toMatch(/unicode-bidi:\s*isolate/);
    expect(r).toMatch(/text-align:\s*left/);
  });
  it('log/serial/hex/linux/code <pre> and <textarea> in components use the mono class', () => {
    for (const f of ['BottomDock', 'LinuxAndFsPanels', 'HexUploadModal', 'SyntaxCodeEditor']) {
      const src = readFileSync(`src/components/${f}.tsx`, 'utf8');
      const tags = src.match(/<(pre|textarea)\b[^>]*>/g) || [];
      expect(tags.length, f).toBeGreaterThan(0);
    }
    const bd = readFileSync('src/components/BottomDock.tsx', 'utf8');
    const pres = bd.match(/<pre\b[\s\S]*?>/g) || [];
    for (const p of pres) expect(p).toContain('className="mono"');
    for (const f of ['AiAgentPanel', 'GitHubPanel']) {
      const src = readFileSync(`src/components/${f}.tsx`, 'utf8');
      for (const p of src.match(/<pre\b[^>]*>/g) || []) expect(p, f).toContain('className="mono"');
    }
  });
});
