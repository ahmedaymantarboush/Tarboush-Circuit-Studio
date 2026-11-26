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
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(outside, 'deep'), { recursive: true });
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
  it.each(['/', '//', '/.', '/etc', `${String.fromCharCode(67)}:\\Windows\\win.ini`, `${String.fromCharCode(67)}:/x`, '\\\\server\\share'])('refuses absolute and Windows-style target %j', async (t) => {
    await expect(rfs.promises.symlink(t, 'abs-link')).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'abs-link'))).toBe(false);
  });
  it.each([`${String.fromCharCode(99)}:`, `${String.fromCharCode(67)}:foo`, `${String.fromCharCode(99)}:foo\\bar`])('refuses a drive-relative target %j', async (t) => {
    await expect(rfs.promises.symlink(t, 'drv-link')).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'drv-link'))).toBe(false);
  });
  it('refuses a Windows-style backslash escape even on POSIX', async () => {
    await expect(rfs.promises.symlink('..\\..\\secret', 'win-rel')).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'win-rel'))).toBe(false);
  });
  it('refuses a relative target that escapes the root', async () => {
    await expect(rfs.promises.symlink('../../secret', path.join('src', 'link-rel'))).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'src', 'link-rel'))).toBe(false);
  });
  it('refuses a target that escapes through a symlinked directory (link path)', async () => {
    fs.symlinkSync(outside, path.join(root, 'dir-out'));
    await expect(rfs.promises.symlink('pw.txt', path.join('dir-out', 'link-thru'))).rejects.toThrow(/outside/);
  });
  it('refuses a relative target that passes through an in-root symlink pointing outside (target path)', async () => {
    fs.symlinkSync(outside, path.join(root, 'inlink'));
    await expect(rfs.promises.symlink('inlink/pw.txt', 'l1')).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'l1'))).toBe(false);
    await expect(rfs.promises.symlink('../inlink/pw.txt', path.join('src', 'l2'))).rejects.toThrow(/outside/);
  });
  it('refuses inlink/../top: the .. applies to the RESOLVED dir, so a lexical collapse cannot slip through', async () => {
    // inlink-deep -> outside/deep: 'inlink-deep/../top' collapses lexically to '<root>/top' but semantically is outside/top.
    fs.symlinkSync(path.join(outside, 'deep'), path.join(root, 'inlink-deep'));
    await expect(rfs.promises.symlink('inlink-deep/../top', 'l3')).rejects.toThrow(/outside/);
    expect(fs.existsSync(path.join(root, 'l3'))).toBe(false);
  });
  it('refuses a chain: link -> in-root link -> outside, then ../x', async () => {
    fs.symlinkSync(outside, path.join(root, 'mid-out'));
    fs.symlinkSync(path.join(root, 'mid-out'), path.join(root, 'chain'));
    await expect(rfs.promises.symlink('chain/../x', 'l4')).rejects.toThrow(/outside/);
    await expect(rfs.promises.symlink('chain/pw.txt', 'l5')).rejects.toThrow(/outside/);
  });
  it('allows a relative target that stays inside, and reads through it', async () => {
    await rfs.promises.symlink('a.txt', path.join('src', 'link-in'));
    await expect(rfs.promises.readFile(path.join('src', 'link-in'), 'utf8')).resolves.toBe('hello');
  });
  it('allows sub/../file when sub is a real in-root directory (a real .. through a real dir)', async () => {
    await rfs.promises.symlink(path.join('src', '..', 'src', 'a.txt'), 'l6');
    await expect(rfs.promises.readFile('l6', 'utf8')).resolves.toBe('hello');
  });
  it('allows a target through an in-root symlink that points INSIDE the root', async () => {
    fs.symlinkSync(path.join(root, 'src'), path.join(root, 'in-inside'));
    await rfs.promises.symlink(path.join('in-inside', 'a.txt'), 'l7');
    await expect(rfs.promises.readFile('l7', 'utf8')).resolves.toBe('hello');
  });
  it('still confines ordinary writes through symlinks to the root', async () => {
    fs.symlinkSync(outside, path.join(root, 'link-out'));
    await expect(rfs.promises.writeFile(path.join('link-out', 'pw.txt'), 'x')).rejects.toThrow();
    expect(fs.readFileSync(path.join(outside, 'pw.txt'), 'utf8')).toBe('top secret');
  });
});
