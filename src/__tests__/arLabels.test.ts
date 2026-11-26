import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/index.css', 'utf8');
describe('mixed Arabic/English labels keep punctuation in place', () => {
  it('selects, options, buttons and labels pick their direction from their own text', () => {
    const m = css.match(/(^|\n)([^{}\n]*select[^{}]*)\{([^}]*unicode-bidi:\s*plaintext[^}]*)\}/);
    expect(m).not.toBeNull();
    for (const sel of ['select', 'option', 'button', 'label']) expect(m![2]).toMatch(new RegExp('(^|[\\s,])' + sel + '(\\s*,|\\s*$)'));
  });
  it('code editor gutter + text row is forced LTR so line numbers stay on the left', () => {
    const src = readFileSync('src/components/SyntaxCodeEditor.tsx', 'utf8');
    const i = src.indexOf('{/* Line Number Gutter */}');
    expect(src.slice(Math.max(0, i - 400), i)).toContain('dir="ltr"');
  });
});
