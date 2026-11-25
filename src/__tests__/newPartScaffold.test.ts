import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const kind = 'scaffold-test-part';
const dir = path.join(root, 'src/parts', kind);
const card = path.join(root, 'docs/validation', `${kind}.md`);
const run = (script: string, ...a: string[]) => spawnSync(process.execPath, [path.join(root, 'scripts', script), ...a], { cwd: root, encoding: 'utf8' });
const cleanup = () => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(card, { force: true }); };

describe('npm run new-part scaffold', () => {
  it('creates part, behavior and card; check-parts passes; card still fails ledger check until filled; refuses duplicates', () => {
    cleanup();
    try {
      const r = run('new-part.mjs', 'Scaffold Test Part', '--behavioral');
      expect(r.status).toBe(0);
      expect(fs.existsSync(path.join(dir, 'part.ts'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'behavior.ts'))).toBe(true);
      expect(fs.readFileSync(path.join(dir, 'part.ts'), 'utf8')).toContain(`kind: '${kind}'`);
      expect(run('check-parts.mjs').status).toBe(0);
      const ledger = run('check-ledgers.mjs');
      expect(ledger.status).not.toBe(0);
      expect(run('new-part.mjs', 'Scaffold Test Part').status).toBe(1);
    } finally { cleanup(); }
  });
  it('rejects a missing name', () => { expect(run('new-part.mjs').status).toBe(2); });
});
