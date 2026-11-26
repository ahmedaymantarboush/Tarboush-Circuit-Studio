// @vitest-environment node
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require_ = createRequire(import.meta.url);
const { createRootFs } = require_('../../desktop/rootFs.cjs');

let tmp: string; let root: string; let outside: string; let rfs: { promises: Record<string, (...a: unknown[]) => Promise<unknown>> };
beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rfs-')));
  root = path.join(tmp, 'proj'); outside = path.join(tmp, 'secret');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true }); fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, 'src', 'a.txt'), 'hello');
  fs.writeFileSync(path.join(outside, 'pw.txt'), 'top secret');
  rfs = createRootFs(root);
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('rootFs symlink targets', () => {
  it('refuses an absolute target outside the root', async () => {
    await expect(rfs.promises.symlink(outside, 'link-abs')).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'link-abs'))).toBe(false);
  });
  it('refuses a relative target that escapes the root', async () => {
    await expect(rfs.promises.symlink('../../secret', path.join('src', 'link-rel'))).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'src', 'link-rel'))).toBe(false);
  });
  it('refuses a target that escapes through a symlinked directory', async () => {
    fs.symlinkSync(outside, path.join(root, 'dir-out'));
    await expect(rfs.promises.symlink('pw.txt', path.join('dir-out', 'link-thru'))).rejects.toThrow(/outside/);
  });
  it('allows a relative target that stays inside, and reads through it', async () => {
    await rfs.promises.symlink('a.txt', path.join('src', 'link-in'));
    await expect(rfs.promises.readFile(path.join('src', 'link-in'), 'utf8')).resolves.toBe('hello');
  });
  it('still confines ordinary writes through symlinks to the root', async () => {
    fs.symlinkSync(outside, path.join(root, 'link-out'));
    await expect(rfs.promises.writeFile(path.join('link-out', 'pw.txt'), 'x')).rejects.toThrow();
    expect(fs.readFileSync(path.join(outside, 'pw.txt'), 'utf8')).toBe('top secret');
  });
});
