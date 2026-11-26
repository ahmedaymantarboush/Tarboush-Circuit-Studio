// @vitest-environment node
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require_ = createRequire(import.meta.url);
const fr = require_('../../desktop/folderRoot.cjs');

let tmp: string; let root: string; let outside: string;
beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'froot-')));
  root = path.join(tmp, 'proj'); outside = path.join(tmp, 'secret');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true }); fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, 'src', 'a.txt'), 'hello');
  fs.writeFileSync(path.join(outside, 'pw.txt'), 'top secret');
  fs.symlinkSync(outside, path.join(root, 'link-out'));
  fs.symlinkSync(path.join(root, 'src', 'a.txt'), path.join(root, 'link-in'));
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('resolveInside', () => {
  it('accepts normal relative paths, including new files in existing dirs', () => {
    expect(fr.resolveInside(root, 'src/a.txt')).toBe(path.join(fs.realpathSync(root), 'src', 'a.txt'));
    expect(fr.resolveInside(root, 'src/new.txt')).toBe(path.join(fs.realpathSync(root), 'src', 'new.txt'));
    expect(fr.resolveInside(root, 'link-in')).toBeTruthy();
  });
  it.each([
    ['..'], ['../secret/pw.txt'], ['src/../../secret/pw.txt'], ['/etc/passwd'], ['C:\\Windows\\win.ini'], ['C:/x'],
    ['\\\\server\\share\\f'], ['src/a.txt\0.png'], [''], ['link-out/pw.txt'], ['link-out'], ['src\\..\\..\\secret\\pw.txt'],
  ])('rejects %j', (rel) => {
    expect(() => fr.resolveInside(root, rel)).toThrow(/outside|invalid/i);
  });
  it('rejects non-string input', () => {
    expect(() => fr.resolveInside(root, 5 as unknown as string)).toThrow(/invalid/i);
  });
});

describe('root registry + operations', () => {
  it('only registered root ids work; renderer-supplied paths cannot become roots', () => {
    const reg = fr.createRegistry();
    expect(() => reg.list('nope', '')).toThrow(/unknown root/i);
    const id = reg.register(root);
    expect(reg.list(id, 'src').map((e: { name: string }) => e.name)).toEqual(['a.txt']);
    expect(reg.read(id, 'src/a.txt')).toBe('hello');
    expect(() => reg.read(id, '../secret/pw.txt')).toThrow(/outside|invalid/i);
    reg.write(id, 'src/b.txt', 'x');
    expect(fs.readFileSync(path.join(root, 'src', 'b.txt'), 'utf8')).toBe('x');
    expect(() => reg.write(id, 'link-out/evil.txt', 'x')).toThrow(/outside|invalid/i);
    expect(fs.existsSync(path.join(outside, 'evil.txt'))).toBe(false);
  });
  it('enforces size limits', () => {
    const reg = fr.createRegistry({ maxFileBytes: 4 });
    const id = reg.register(root);
    expect(() => reg.read(id, 'src/a.txt')).toThrow(/too large/i);
    expect(() => reg.write(id, 'src/c.txt', '12345')).toThrow(/too large/i);
  });
  it('list skips node_modules and .git internals and caps entry count', () => {
    fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
    const reg = fr.createRegistry({ maxEntries: 1 });
    const id = reg.register(root);
    const names = reg.list(id, '').map((e: { name: string }) => e.name);
    expect(names).not.toContain('node_modules');
    expect(names.length).toBeLessThanOrEqual(1);
  });
  it.each([['.git/config'], ['.GIT/config'], ['src/.git/HEAD'], ['node_modules/x/index.js'], ['a\\node_modules\\b.js']])(
    'read and write refuse %s', (p) => {
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    fs.writeFileSync(path.join(root, '.git', 'config'), 'token=abc');
    const reg = fr.createRegistry(); const id = reg.register(root);
    expect(() => reg.read(id, p)).toThrow(/not allowed/);
    expect(() => reg.write(id, p, 'x')).toThrow(/not allowed/);
  });
  it('still reads ordinary files whose names merely contain git', () => {
    fs.writeFileSync(path.join(root, 'src', 'gitignore-notes.txt'), 'ok');
    const reg = fr.createRegistry(); const id = reg.register(root);
    expect(reg.read(id, 'src/gitignore-notes.txt')).toBe('ok');
  });
  it('scan skips .git, node_modules and symlinks, and returns sizes', () => {
    const reg = fr.createRegistry(); const id = reg.register(root);
    const r = reg.scan(id);
    const paths = r.files.map((f: { path: string }) => f.path);
    expect(paths).toContain('src/a.txt');
    expect(paths.some((p: string) => /(^|\/)(\.git|node_modules)(\/|$)/.test(p))).toBe(false);
    expect(paths).not.toContain('link-in');
    expect(paths.every((p: string) => !p.startsWith('link-out'))).toBe(true);
  });
  it('scan enforces the total-bytes cap and the file-count cap', () => {
    const big = fr.createRegistry({ maxTotalBytes: 3 }); const id = big.register(root);
    expect(() => big.scan(id)).toThrow(/total size/);
    const many = fr.createRegistry({ maxEntries: 1 }); const id2 = many.register(root);
    expect(() => many.scan(id2)).toThrow(/too many files/);
  });
});

describe('registry.rootPath (main process only)', () => {
  it('returns the real path of a registered root and throws for an unknown id', () => {
    const reg = fr.createRegistry();
    const id = reg.register(root);
    expect(reg.rootPath(id)).toBe(fs.realpathSync(root));
    expect(() => reg.rootPath('nope')).toThrow(/unknown root/);
  });
});
