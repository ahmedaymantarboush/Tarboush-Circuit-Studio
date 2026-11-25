import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// On a 390px phone the board picker in the editor toolbar was squeezed to 12px wide (five items on one nowrap row).
const src = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'EditorMenuBar.tsx'), 'utf8');
const phoneRow = src.slice(src.indexOf('<div className="editor-toolbar-row"'), src.indexOf('PLAIN_LABELS.aiHelp'));

describe('phone editor toolbar keeps the board picker usable', () => {
  it('the row wraps instead of squeezing its buttons', () => {
    expect(phoneRow).not.toMatch(/flexWrap:\s*'nowrap'/);
  });
  it('the board picker never gets narrower than 96px', () => {
    const m = /<select[\s\S]*?minWidth:\s*(\d+)/.exec(phoneRow);
    expect(m, 'board select has a minWidth').toBeTruthy();
    expect(Number(m![1])).toBeGreaterThanOrEqual(96);
  });
});
