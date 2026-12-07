// @vitest-environment node
// The gate refuses an engine fixture reached through a symlink: the pin check passes on such a tree, and then three ESP32-C3 tests
// fail because vite resolves the symlink out of the checkout and cannot load it. A red that looks like code is worse than a refusal.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('gate fixture symlink guard', async () => {
  const { fixtureSymlinkProblem } = await import('../../scripts/gate-env.mjs');

  it('names a symlinked install and accepts a real directory or a missing one', () => {
    const root = mkdtempSync(join(tmpdir(), 'gate-fixture-symlink-'));
    try {
      const real = join(root, 'real');
      mkdirSync(real);
      writeFileSync(join(real, 'install.json'), '{}');
      const link = join(root, 'link');
      symlinkSync(real, link);

      // the shape that was measured: a real install directory whose files are symlinks into another checkout
      const borrowed = join(root, 'borrowed');
      mkdirSync(borrowed);
      symlinkSync(join(real, 'install.json'), join(borrowed, 'install.json'));

      // the control: the real directory this points at is not the problem, so the check is about the link and not about the path
      expect(fixtureSymlinkProblem(real)).toBeNull();
      expect(fixtureSymlinkProblem(link)).toContain(link);
      expect(fixtureSymlinkProblem(link)).toContain('is a symlink');
      expect(fixtureSymlinkProblem(borrowed)).toContain(join(borrowed, 'install.json'));
      expect(fixtureSymlinkProblem(join(root, 'absent'))).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
