import { describe, expect, it } from 'vitest';
import { checkRelPath, desktopBackend, getFolderBackend, webFsBackend, webReadonlyBackend, FOLDER_LIMITS } from '../services/folderBackend';

// Minimal in-memory File System Access handles.
type Node = { dir: Record<string, Node> } | { text: string };
function dirHandle(name: string, tree: Record<string, Node>, writes: string[] = [], perm = 'granted'): any {
  const get = (n: string, kind: string) => { const x = tree[n]; if (!x) throw Object.assign(new Error('NotFound'), { name: 'NotFoundError' }); if (kind === 'dir' && !('dir' in x)) throw new Error('TypeMismatch'); return x; };
  return {
    kind: 'directory', name,
    queryPermission: async () => perm, requestPermission: async () => perm,
    async getDirectoryHandle(n: string) { return dirHandle(n, (get(n, 'dir') as any).dir, writes, perm); },
    async getFileHandle(n: string, o?: { create?: boolean }) {
      if (!tree[n] && o?.create) tree[n] = { text: '' };
      const node = get(n, 'file') as any;
      return { kind: 'file', getFile: async () => ({ size: node.text.length, text: async () => node.text }), createWritable: async () => ({ write: async (t: string) => { node.text = t; writes.push(`${n}=${t}`); }, close: async () => {} }) };
    },
    async *entries() { for (const [n, x] of Object.entries(tree)) yield [n, 'dir' in x ? { kind: 'directory', name: n, ...dirHandle(n, x.dir, writes, perm) } : { kind: 'file', name: n, getFile: async () => ({ size: x.text.length, text: async () => x.text }) }]; },
  };
}
const TREE = (): Record<string, Node> => ({ 'a.txt': { text: 'hello' }, src: { dir: { 'b.c': { text: 'int x;' } } }, '.git': { dir: { config: { text: 'tok' } } }, node_modules: { dir: { 'x.js': { text: '1' } } } });

describe('checkRelPath', () => {
  it.each(['..', '../x', 'a/../../x', '/etc/passwd', 'C:\\x', 'C:/x', 'a\0b', '', '.git/config', '.GIT/config', 'src/node_modules/x', 'a\\.git\\b'])('refuses %j', (p) => {
    expect(() => checkRelPath(p)).toThrow();
  });
  it('accepts normal paths and allows an empty root when asked', () => {
    expect(checkRelPath('src/b.c')).toEqual(['src', 'b.c']);
    expect(checkRelPath('', { allowEmpty: true })).toEqual([]);
    expect(checkRelPath('src/gitignore.txt')).toEqual(['src', 'gitignore.txt']);
  });
});

describe('web File System Access backend', () => {
  it('lists, reads, writes and scans, hiding .git and node_modules', async () => {
    const writes: string[] = []; const b = webFsBackend(async () => dirHandle('proj', TREE(), writes));
    await expect(b.read('a.txt')).rejects.toThrow(/No folder/);
    expect(await b.pick()).toEqual({ name: 'proj' });
    expect((await b.list()).map((e) => e.name).sort()).toEqual(['a.txt', 'src']);
    expect(await b.read('src/b.c')).toBe('int x;');
    await b.write('src/new.txt', 'n'); expect(writes).toContain('new.txt=n');
    const s = await b.scan(); expect(s.files.map((f) => f.path).sort()).toEqual(['a.txt', 'src/b.c', 'src/new.txt']);
    for (const p of ['.git/config', '../a.txt', '/a.txt']) { await expect(b.read(p)).rejects.toThrow(); await expect(b.write(p, 'x')).rejects.toThrow(); }
  });
  it('write fails clearly when permission is denied, and the picker cancel resolves to null', async () => {
    const b = webFsBackend(async () => dirHandle('proj', TREE(), [], 'denied')); await b.pick();
    await expect(b.write('a.txt', 'x')).rejects.toThrow(/permission/i);
    const c = webFsBackend(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); });
    expect(await c.pick()).toBeNull();
  });
  it('enforces the per-file size cap on write', async () => {
    const b = webFsBackend(async () => dirHandle('proj', TREE())); await b.pick();
    await expect(b.write('big.txt', 'x'.repeat(FOLDER_LIMITS.maxFileBytes + 1))).rejects.toThrow(/too large/);
  });
});

describe('web read-only backend', () => {
  const file = (rel: string, text: string) => Object.assign(new File([text], rel.split('/').pop()!), { webkitRelativePath: rel });
  it('reads a picked folder, skips .git and node_modules, and refuses to write', async () => {
    const list = [file('proj/a.txt', 'hello'), file('proj/src/b.c', 'int x;'), file('proj/.git/config', 'tok'), file('proj/node_modules/x.js', '1')] as unknown as FileList;
    const b = webReadonlyBackend(async () => list);
    expect(b.writable).toBe(false);
    expect(await b.pick()).toEqual({ name: 'proj' });
    expect((await b.list()).map((e) => `${e.name}:${e.dir}`).sort()).toEqual(['a.txt:false', 'src:true']);
    expect(await b.read('src/b.c')).toBe('int x;');
    await expect(b.read('.git/config')).rejects.toThrow(/not allowed/);
    await expect(b.write('a.txt', 'x')).rejects.toThrow(/only read/);
    expect((await b.scan()).totalBytes).toBe(11);
  });
});

describe('desktop backend and selection', () => {
  it('maps the IPC replies, surfaces errors as messages, and needs a pick first', async () => {
    const calls: any[] = [];
    const api = { pick: async () => ({ ok: true, data: { rootId: 'r1', name: 'proj' } }), list: async (a: any) => (calls.push(a), { ok: true, data: [] }), read: async () => ({ ok: false, error: { message: 'path is not allowed' } }), write: async () => ({ ok: true, data: { written: true } }), scan: async () => ({ ok: true, data: { files: [], totalBytes: 0 } }) };
    const b = desktopBackend(api);
    await expect(b.list()).rejects.toThrow(/No folder/);
    expect(await b.pick()).toEqual({ name: 'proj' });
    await b.list('src'); expect(calls[0]).toEqual({ rootId: 'r1', path: 'src' });
    await expect(b.read('.git/config')).rejects.toThrow(/not allowed/);
  });
  it('chooses desktop, then File System Access, then read-only, then none (which explains itself and never throws on creation)', async () => {
    expect(getFolderBackend({ desktop: { pick: () => null }, showDirectoryPicker: async () => ({}) as any }).kind).toBe('desktop');
    expect(getFolderBackend({ showDirectoryPicker: async () => ({}) as any }).kind).toBe('web-fs');
    expect(getFolderBackend({ pickFiles: async () => null }).kind).toBe('web-readonly');
    const none = getFolderBackend({});
    expect(none.kind).toBe('none'); expect(none.unavailableReason).toMatch(/not available/);
    await expect(none.pick()).rejects.toThrow(/not available/);
  });
});
