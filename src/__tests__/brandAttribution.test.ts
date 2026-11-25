// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('brand attribution wording', () => {
  it('ledger notes and the fezbot README state the owner approval, not a personal attribution', () => {
    const ledger = readFileSync('docs/ledgers/images.json', 'utf8');
    const readme = readFileSync('public/brand/fezbot/README.md', 'utf8');
    expect(ledger).not.toMatch(/chosen by ahmed/i);
    expect(readme).not.toMatch(/chosen by ahmed/i);
    expect(readme).toMatch(/approved by the project owner/i);
    expect(readme).not.toMatch(/nothing in the app uses these files yet/i);
  });
});
