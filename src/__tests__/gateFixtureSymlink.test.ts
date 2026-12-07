// @vitest-environment node
// The gate refuses an engine fixture reached through a symlink: the pin check passes on such a tree, and then three ESP32-C3 tests
// fail because vite resolves the symlink out of the checkout and cannot load it. A red that looks like code is worse than a refusal.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

      // a symlink one level down: the fixture may grow a subdirectory, and the guard has to follow it
      const nested = join(real, 'roms');
      mkdirSync(nested);
      writeFileSync(join(root, 'rom.bin'), 'x');
      symlinkSync(join(root, 'rom.bin'), join(nested, 'rom.bin'));
      expect(fixtureSymlinkProblem(real)).toContain(join(nested, 'rom.bin'));
      rmSync(join(nested, 'rom.bin'));

      // a fixture the gate cannot read is a problem, not a pass: failing open here is the one case the guard cannot tell apart
      const unreadable = join(root, 'unreadable');
      mkdirSync(unreadable);
      chmodSync(unreadable, 0o000);
      try {
        expect(fixtureSymlinkProblem(unreadable)).toContain('cannot be read');
      } finally {
        chmodSync(unreadable, 0o755);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
