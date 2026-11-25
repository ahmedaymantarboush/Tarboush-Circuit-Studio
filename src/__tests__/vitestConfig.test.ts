// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { configDefaults } from 'vitest/config';
import config from '../../vitest.config';

describe('vitest discovery', () => {
  it('excludes the vendored esp32sim source tree (its own tests are not ours)', () => {
    const exclude = (config as any).test?.exclude ?? [];
    expect(exclude).toContain('**/.esp32sim-src/**');
    // defaults (node_modules, dist, ...) must stay excluded
    for (const d of configDefaults.exclude) expect(exclude).toContain(d);
  });
});
