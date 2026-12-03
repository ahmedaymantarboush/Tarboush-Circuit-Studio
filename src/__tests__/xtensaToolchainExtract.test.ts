import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cacheRoot, extractTar, resolveThroughExisting } from '../../scripts/xtensa-toolchain-lib.mjs';

const PIN = 'b'.repeat(64);
const member = (p: string, opts: { type?: string; link?: string; mode?: string; body?: string; copyFrom?: string } = {}) => ({
  path: p, type: opts.type ?? '0', link: opts.link ?? '', size: (opts.body ?? '').length,
  mode: opts.mode ?? '0644', data: Buffer.from(opts.body ?? '', 'latin1'), copyFrom: opts.copyFrom,
});
const sandbox = () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xtensa-extract-'));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  return { base, repo, dest: path.join(base, 'cache', 'xtensa'), cache: path.join(base, 'cache') };
};
const leftovers = (cache: string) => (fs.existsSync(cache) ? fs.readdirSync(cache).filter((n) => n.startsWith('.xtensa-extract-')) : []);

describe('extracting the reader’s entries', () => {
  it('writes files, directories and symlinks under the destination, with the pin file written last', () => {
    const { base, repo, dest } = sandbox();
    const out = extractTar([
      member('d', { type: '5', mode: '0755' }),
      member('d/f.txt', { body: 'hello' }),
      member('d/link', { type: '2', link: 'f.txt' }),
    ], dest, { repoRoot: repo, pinSha256: PIN });
    expect(out).toEqual({ files: 1, dirs: 1, symlinks: 1, hardlinks: 0 });
    expect(fs.readFileSync(path.join(dest, 'd/f.txt'), 'utf8')).toBe('hello');
    expect(fs.statSync(path.join(dest, 'd/f.txt')).mode & 0o777).toBe(0o644);
    expect(fs.lstatSync(path.join(dest, 'd/link')).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(dest, '.xtensa-pin.sha256'), 'utf8')).toBe(`${PIN}\n`);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a destination inside the repo, so nothing is written into the checkout', () => {
    const { base, repo } = sandbox();
    expect(() => extractTar([member('f', { body: 'x' })], path.join(repo, 'cache'), { repoRoot: repo, pinSha256: PIN })).toThrow(/inside the repo/);
    expect(fs.readdirSync(repo)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a parent that is a symlink created earlier in the same run, and writes nothing through it', () => {
    const { base, repo, dest } = sandbox();
    expect(() => extractTar([
      member('sub', { type: '2', link: '.' }),
      member('sub/x', { body: 'x' }),
    ], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/symlink/);
    expect(fs.existsSync(dest)).toBe(false);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('materialises a hardlink as a copy of copyFrom, never a link, and copyFrom is the only source', () => {
    const { base, repo, dest } = sandbox();
    const out = extractTar([
      member('f', { body: 'from-f' }),
      member('g', { body: 'from-g' }),
      member('h', { type: '1', link: 'f', copyFrom: 'g' }),
    ], dest, { repoRoot: repo, pinSha256: PIN });
    expect(out.hardlinks).toBe(1);
    const h = path.join(dest, 'h');
    expect(fs.readFileSync(h, 'utf8')).toBe('from-g');
    expect(fs.lstatSync(h).isFile()).toBe(true);
    expect(fs.statSync(h).ino).not.toBe(fs.statSync(path.join(dest, 'g')).ino);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('a hardlink chain resolves to the final regular file’s bytes', () => {
    const { base, repo, dest } = sandbox();
    extractTar([
      member('f', { body: 'final-bytes' }),
      member('h1', { type: '1', link: 'f', copyFrom: 'f' }),
      member('h2', { type: '1', link: 'h1', copyFrom: 'f' }),
    ], dest, { repoRoot: repo, pinSha256: PIN });
    expect(fs.readFileSync(path.join(dest, 'h2'), 'utf8')).toBe('final-bytes');
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a hardlink whose source this run did not write, or whose source path is not safe', () => {
    const { base, repo, dest } = sandbox();
    expect(() => extractTar([member('h', { type: '1', link: 'f', copyFrom: '../../../etc/hostname' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/not a safe relative path/);
    expect(() => extractTar([member('h', { type: '1', link: 'f', copyFrom: 'never-written' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/has not written/);
    expect(fs.existsSync(dest)).toBe(false);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a symlink member that is absolute or escapes the root, even hand-built', () => {
    const { base, repo, dest } = sandbox();
    expect(() => extractTar([member('evil', { type: '2', link: '/etc/passwd' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/absolute/);
    expect(() => extractTar([member('evil', { type: '2', link: '../../etc/passwd' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/outside the archive/);
    expect(() => extractTar([member('d/evil', { type: '2', link: 'sub/../x' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/after a named segment/);
    expect(fs.existsSync(dest)).toBe(false);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('strips setuid, setgid, sticky and group/world write, including on an empty file nothing writes back', () => {
    const { base, repo, dest } = sandbox();
    extractTar([member('s', { body: 'x', mode: '6777' }), member('empty', { body: '', mode: '6777' })], dest, { repoRoot: repo, pinSha256: PIN });
    expect(fs.statSync(path.join(dest, 's')).mode & 0o7777).toBe(0o755);
    expect(fs.statSync(path.join(dest, 'empty')).mode & 0o7777).toBe(0o755);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('a late failing entry leaves no final directory and no staging directory behind', () => {
    const { base, repo, dest, cache } = sandbox();
    expect(() => extractTar([
      member('a', { body: 'first' }),
      member('b', { type: '9' }),
    ], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/no extraction rule/);
    expect(fs.existsSync(dest)).toBe(false);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('a rerun over a partial leftover tree fails closed and leaves it untouched', () => {
    const { base, repo, dest, cache } = sandbox();
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, 'leftover'), 'keep');
    expect(() => extractTar([member('f', { body: 'x' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/exist|ENOTEMPTY/i);
    expect(fs.readdirSync(dest)).toEqual(['leftover']);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('a nonexistent cache under a symlink into the repo is refused, however deep the missing tail', () => {
    const { base, repo } = sandbox();
    fs.symlinkSync(repo, path.join(base, 'linkrepo'));
    expect(() => extractTar([member('f', { body: 'x' })], path.join(base, 'linkrepo', 'cache'), { repoRoot: repo, pinSha256: PIN })).toThrow(/inside the repo/);
    expect(() => extractTar([member('f', { body: 'x' })], path.join(base, 'linkrepo', 'a', 'b', 'cache'), { repoRoot: repo, pinSha256: PIN })).toThrow(/inside the repo/);
    expect(fs.readdirSync(repo)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('a cache that resolves to an ancestor of the repo, directly or through a symlink, is refused', () => {
    const { base, repo } = sandbox();
    fs.symlinkSync(base, path.join(base, 'linkanc'));
    expect(() => extractTar([member('f', { body: 'x' })], base, { repoRoot: repo, pinSha256: PIN })).toThrow(/ancestor of the repo/);
    expect(() => extractTar([member('f', { body: 'x' })], path.join(base, 'linkanc'), { repoRoot: repo, pinSha256: PIN })).toThrow(/ancestor of the repo/);
    expect(fs.readdirSync(repo)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('writes to the resolved cache path, not through a symlinked cache root', () => {
    const { base, repo } = sandbox();
    fs.mkdirSync(path.join(base, 'real'));
    fs.symlinkSync(path.join(base, 'real'), path.join(base, 'link'));
    extractTar([member('f', { body: 'x' })], path.join(base, 'link', 'xtensa'), { repoRoot: repo, pinSha256: PIN });
    expect(fs.readFileSync(path.join(base, 'real', 'xtensa', 'f'), 'utf8')).toBe('x');
    expect(fs.lstatSync(path.join(base, 'link')).isSymbolicLink()).toBe(true);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a member that would collide with the pin file, in its own words', () => {
    const { base, repo, dest } = sandbox();
    expect(() => extractTar([member('.xtensa-pin.sha256', { body: 'fake' })], dest, { repoRoot: repo, pinSha256: PIN })).toThrow(/collide with the pin file/);
    expect(fs.existsSync(dest)).toBe(false);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('the path cacheRoot returns is already its own realpath: symlinked parent, symlinked root, nonexistent tail', () => {
    const { base, repo } = sandbox();
    fs.mkdirSync(path.join(base, 'real'));
    fs.symlinkSync(path.join(base, 'real'), path.join(base, 'link'));
    for (const candidate of [
      path.join(base, 'real', 'cache'),
      path.join(base, 'link', 'cache'),
      path.join(base, 'real', 'a', 'b', 'cache'),
      path.join(base, 'link', 'a', 'b', 'cache'),
    ]) {
      const resolved = cacheRoot(candidate, repo);
      // already fully resolved: resolving it again changes nothing, and for the paths that exist realpath agrees
      expect(resolveThroughExisting(resolved), candidate).toBe(resolved);
      if (fs.existsSync(resolved)) expect(fs.realpathSync(resolved), candidate).toBe(resolved);
      // the deepest existing ancestor resolves to itself plus the missing tail
      expect(resolved.endsWith(path.join('cache')), candidate).toBe(true);
    }
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses to extract without a valid pin sha256, because the pin file is what marks a tree complete', () => {
    const { base, repo, dest } = sandbox();
    expect(() => extractTar([member('f', { body: 'x' })], dest, { repoRoot: repo, pinSha256: 'not-a-sha' })).toThrow(/pin sha256/);
    expect(fs.existsSync(dest)).toBe(false);
    fs.rmSync(base, { recursive: true, force: true });
  });
});
