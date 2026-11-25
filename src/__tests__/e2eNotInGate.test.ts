import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
describe('e2e audit is local-only', () => {
  it('is not run by the default gate and playwright-core is a devDependency only', () => {
    const gate = fs.readFileSync(path.join(root, 'scripts/gate.mjs'), 'utf8');
    expect(gate).not.toMatch(/e2e|playwright/i);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.scripts.e2e).toContain('e2e/audit.mjs');
    expect(pkg.devDependencies['playwright-core']).toBeTruthy();
    expect(pkg.dependencies?.['playwright-core']).toBeUndefined();
  });
});
