import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractTar } from '../../scripts/xtensa-toolchain-lib.mjs';

const member = (p: string, opts: { type?: string; link?: string; mode?: string; body?: string; copyFrom?: string } = {}) => ({
  path: p, type: opts.type ?? '0', link: opts.link ?? '', size: (opts.body ?? '').length,
  mode: opts.mode ?? '0644', data: Buffer.from(opts.body ?? '', 'latin1'), copyFrom: opts.copyFrom,
});
const sandbox = () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xtensa-extract-'));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  return { base, repo, dest: path.join(base, 'cache', 'xtensa') };
};

describe('extracting the reader’s entries', () => {
  it('writes files, directories and symlinks under the destination and counts them', () => {
    const { base, repo, dest } = sandbox();
    const out = extractTar([
      member('d', { type: '5', mode: '0755' }),
      member('d/f.txt', { body: 'hello' }),
      member('d/link', { type: '2', link: 'f.txt' }),
    ], dest, { repoRoot: repo });
    expect(out).toEqual({ files: 1, dirs: 1, symlinks: 1, hardlinks: 0 });
    expect(fs.readFileSync(path.join(dest, 'd/f.txt'), 'utf8')).toBe('hello');
    expect(fs.statSync(path.join(dest, 'd/f.txt')).mode & 0o777).toBe(0o644);
    expect(fs.lstatSync(path.join(dest, 'd/link')).isSymbolicLink()).toBe(true);
    expect(fs.readlinkSync(path.join(dest, 'd/link'))).toBe('f.txt');
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a destination inside the repo, so nothing is written into the checkout', () => {
    const { base, repo } = sandbox();
    expect(() => extractTar([member('f', { body: 'x' })], path.join(repo, 'cache'), { repoRoot: repo })).toThrow(/inside the repo/);
    expect(fs.readdirSync(repo)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a member whose parent on disk is a symlink, and writes nothing through it', () => {
    const { base, repo, dest } = sandbox();
    const outside = path.join(base, 'outside');
    fs.mkdirSync(outside);
    fs.mkdirSync(dest, { recursive: true });
    fs.symlinkSync(outside, path.join(dest, 'sub'));
    expect(() => extractTar([member('sub/x', { body: 'x' })], dest, { repoRoot: repo })).toThrow(/symlink/);
    expect(fs.readdirSync(outside)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('materialises a hardlink as a copy of copyFrom, never a link, and copyFrom is the only source', () => {
    const { base, repo, dest } = sandbox();
    const out = extractTar([
      member('f', { body: 'from-f' }),
      member('g', { body: 'from-g' }),
      member('h', { type: '1', link: 'f', copyFrom: 'g' }),
    ], dest, { repoRoot: repo });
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
    ], dest, { repoRoot: repo });
    expect(fs.readFileSync(path.join(dest, 'h2'), 'utf8')).toBe('final-bytes');
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a member path that is not a safe relative path, even if it reached the extractor', () => {
    const { base, repo, dest } = sandbox();
    expect(() => extractTar([member('a/../../etc/passwd', { body: 'x' })], dest, { repoRoot: repo })).toThrow(/safe relative path/);
    expect(() => extractTar([member('/etc/passwd', { body: 'x' })], dest, { repoRoot: repo })).toThrow(/safe relative path/);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('strips setuid, setgid, sticky and group/world write even if an entry claims them', () => {
    const { base, repo, dest } = sandbox();
    extractTar([member('s', { body: 'x', mode: '6777' })], dest, { repoRoot: repo });
    expect(fs.statSync(path.join(dest, 's')).mode & 0o7777).toBe(0o755);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('an empty file with a claimed setuid mode still comes out 0755 (nothing writes it back)', () => {
    const { base, repo, dest } = sandbox();
    extractTar([member('empty', { body: '', mode: '6777' })], dest, { repoRoot: repo });
    expect(fs.statSync(path.join(dest, 'empty')).mode & 0o7777).toBe(0o755);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses to overwrite an existing path, including a symlink at the final component', () => {
    const { base, repo, dest } = sandbox();
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, 'exists'), 'keep');
    fs.symlinkSync('/etc/passwd', path.join(dest, 'linked'));
    expect(() => extractTar([member('exists', { body: 'new' })], dest, { repoRoot: repo })).toThrow(/exist/i); // O_EXCL: EEXIST, never a truncate
    expect(fs.readFileSync(path.join(dest, 'exists'), 'utf8')).toBe('keep');
    expect(() => extractTar([member('linked', { body: 'new' })], dest, { repoRoot: repo })).toThrow(/exist/i);
    // and a symlink MEMBER may not replace an existing path either
    expect(() => extractTar([member('exists', { type: '2', link: 'x' })], dest, { repoRoot: repo })).toThrow(/refusing to overwrite/);
    fs.rmSync(base, { recursive: true, force: true });
  });
});
