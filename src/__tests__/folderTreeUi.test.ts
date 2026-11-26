import { describe, expect, it } from 'vitest';
import { copyPath, gitMarks } from '../services/folderTreeUi';
import type { TreeNode } from '../services/folderTree';

describe('copyPath', () => {
  it('puts "(copy)" before the extension, next to the original', () => {
    expect(copyPath('src/main.ino', () => false)).toBe('src/main (copy).ino');
    expect(copyPath('notes.txt', () => false)).toBe('notes (copy).txt');
  });
  it('files without an extension and dotfiles', () => {
    expect(copyPath('README', () => false)).toBe('README (copy)');
    expect(copyPath('.env', () => false)).toBe('.env (copy)');
    expect(copyPath('a.tar.gz', () => false)).toBe('a.tar (copy).gz');
  });
  it('never overwrites: adds numbers when the copy exists', () => {
    const taken = new Set(['src/main (copy).ino', 'src/main (copy 2).ino']);
    expect(copyPath('src/main.ino', (p) => taken.has(p))).toBe('src/main (copy 3).ino');
  });
});

describe('gitMarks', () => {
  const tree: TreeNode[] = [
    { name: 'src', path: 'src', dir: true, children: [{ name: 'main.ino', path: 'src/main.ino', dir: false }, { name: 'x', path: 'src/x', dir: true, children: [{ name: 'y.txt', path: 'src/x/y.txt', dir: false }] }] },
    { name: 'docs', path: 'docs', dir: true, children: [] },
    { name: 'project.tcs', path: 'project.tcs', dir: false },
  ];
  it('marks files by state and folders that contain a change', () => {
    const m = gitMarks([{ path: 'src/main.ino', state: 'modified' }, { path: 'src/x/y.txt', state: 'untracked' }]);
    expect(m.get('src/main.ino')).toBe('modified');
    expect(m.get('src/x/y.txt')).toBe('untracked');
    expect(m.get('src')).toBe('contains-changes'); expect(m.get('src/x')).toBe('contains-changes');
    expect(m.has('docs')).toBe(false); expect(m.has('project.tcs')).toBe(false);
    void tree;
  });
  it('a deleted file still marks its folders', () => {
    const m = gitMarks([{ path: 'docs/old.md', state: 'deleted' }]);
    expect(m.get('docs/old.md')).toBe('deleted'); expect(m.get('docs')).toBe('contains-changes');
  });
  it('a folder that is itself reported keeps its own state', () => {
    expect(gitMarks([{ path: 'new', state: 'untracked' }]).get('new')).toBe('untracked');
  });
  it('no changes gives no marks', () => { expect(gitMarks([]).size).toBe(0); });
});
