import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { copiedRoot, realRoot, removeRoot, runScript } from './helpers/repoFixture';

const kind = 'scaffold-test-part';
let root: string;
beforeAll(() => { root = copiedRoot(); });
afterAll(() => removeRoot(root));

describe('npm run new-part scaffold', () => {
  it('creates part, behavior and card; check-parts passes; card still fails ledger check until filled; refuses duplicates; touches only the fixture', () => {
    const dir = path.join(root, 'src/parts', kind);
    const r = runScript(root, 'new-part.mjs', 'Scaffold Test Part', '--behavioral');
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(dir, 'part.ts'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'behavior.ts'))).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'part.ts'), 'utf8')).toContain(`kind: '${kind}'`);
    expect(runScript(root, 'check-parts.mjs').status).toBe(0);
    expect(runScript(root, 'check-ledgers.mjs').status).not.toBe(0);
    expect(runScript(root, 'new-part.mjs', 'Scaffold Test Part').status).toBe(1);
    expect(fs.existsSync(path.join(realRoot, 'src/parts', kind))).toBe(false);
    expect(fs.existsSync(path.join(realRoot, 'docs/validation', `${kind}.md`))).toBe(false);
  });
  it('rejects a missing name', () => { expect(runScript(root, 'new-part.mjs').status).toBe(2); });
});
