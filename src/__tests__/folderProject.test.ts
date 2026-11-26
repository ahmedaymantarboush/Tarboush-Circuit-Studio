// @vitest-environment node
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desktopBackend, webFsBackend, webReadonlyBackend, type FolderBackend } from '../services/folderBackend';
import { listTree, createFile, createDir, renameEntry, deleteEntry, saveFileChecked, readFileWithHash } from '../services/folderTree';
import { PROJECT_FILE, emptyFolderState, openFolderProject, saveFolderProject, serializeFolderProject, textHash } from '../services/folderProject';
import { normalizeTcsProject } from '../services/exportService';
import type { TcsProject } from '../types/circuit';
const require_ = createRequire(import.meta.url);
const { createRegistry } = require_('../../desktop/folderRoot.cjs');
const { registerFolderIpc } = require_('../../desktop/folderIpc.cjs');

const base = (): TcsProject => ({ format: 'tarboush-project', version: 1, exportedAt: '2026-01-01T00:00:00.000Z', name: 'Blinker', boards: [], fileGroups: { g: [{ name: 'main.c', content: 'int main(){}' }] }, components: [], wires: [], activeBoardId: '' } as TcsProject);

// A real desktop backend: the same folder registry and IPC handlers the app uses, called in process.
let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fproj-'))); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
async function desktop(dirName: string): Promise<{ b: FolderBackend; dir: string }> {
  const dir = path.join(tmp, `${dirName}-${n++}`); fs.mkdirSync(dir, { recursive: true });
  const handlers = new Map<string, (e: unknown, a: unknown) => Promise<any>>();
  const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [dir] }) };
  registerFolderIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: () => true, registry: createRegistry(), dialog });
  const ev = {}; const api = Object.fromEntries(['pick', 'list', 'read', 'write', 'scan', 'mkdir', 'remove', 'rename'].map((k) => [k, (a?: unknown) => handlers.get(`folder:${k}`)!(ev, a)]));
  const b = desktopBackend(api); await b.pick(); return { b, dir };
}

describe('serialize', () => {
  it('is stable: key order does not matter, hostDevices is kept with the project, ends with a newline', () => {
    const a = { ...base(), hostDevices: { camera: { b: { id: 'x', label: 'USB' } } } } as TcsProject;
    const b = Object.fromEntries(Object.entries(a).reverse()) as unknown as TcsProject;
    const sa = serializeFolderProject(a, 'T'); const sb = serializeFolderProject(b, 'T');
    expect(sa).toBe(sb); expect(JSON.parse(sa).hostDevices).toEqual({ camera: { b: { id: 'x', label: 'USB' } } }); expect(sa.endsWith('}\n')).toBe(true);
    expect(sa.indexOf('"format"')).toBeLessThan(sa.indexOf('"name"')); expect(sa.indexOf('"name"')).toBeLessThan(sa.indexOf('"boards"'));
    expect(JSON.parse(sa).exportedAt).toBe('T');
  });
  it('round-trips through normalizeTcsProject, so existing project files and folder files are the same thing', () => {
    const s = serializeFolderProject(base(), 'T');
    expect(normalizeTcsProject(JSON.parse(s)).project.name).toBe('Blinker');
  });
});

describe('open and save on a real desktop folder', () => {
  it('a folder with no project.tcs says so; the first save creates it', async () => {
    const { b, dir } = await desktop('new');
    expect(await openFolderProject(b)).toEqual({ status: 'no-project' });
    const r = await saveFolderProject(b, base(), emptyFolderState(), { now: () => '2026-11-26T00:00:00.000Z' });
    expect(r.status).toBe('saved');
    const text = fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8');
    expect(JSON.parse(text).name).toBe('Blinker'); expect(text.endsWith('\n')).toBe(true);
    const o = await openFolderProject(b); expect(o.status).toBe('opened');
  });
  it('saving unchanged content writes nothing (no git diff); a real change writes and updates exportedAt', async () => {
    const { b, dir } = await desktop('same');
    let st = (await saveFolderProject(b, base(), emptyFolderState(), { now: () => 'T1' }) as any).state;
    const before = fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8'); const mt = fs.statSync(path.join(dir, PROJECT_FILE)).mtimeMs;
    const again = await saveFolderProject(b, { ...base(), exportedAt: 'something else' }, st, { now: () => 'T2' });
    expect(again.status).toBe('unchanged'); expect(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).toBe(before); expect(fs.statSync(path.join(dir, PROJECT_FILE)).mtimeMs).toBe(mt);
    const changed = await saveFolderProject(b, { ...base(), name: 'Blinker 2' }, st, { now: () => 'T3' });
    expect(changed.status).toBe('saved'); expect(JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8'))).toMatchObject({ name: 'Blinker 2', exportedAt: 'T3' });
  });
  it('does not overwrite a change made outside the app (git pull, an editor): conflict, file untouched; force overwrites', async () => {
    const { b, dir } = await desktop('conflict');
    const st = (await saveFolderProject(b, base(), emptyFolderState()) as any).state;
    const theirs = JSON.stringify({ ...base(), name: 'From git' }, null, 2);
    fs.writeFileSync(path.join(dir, PROJECT_FILE), theirs);
    const r = await saveFolderProject(b, { ...base(), name: 'Mine' }, st);
    expect(r).toMatchObject({ status: 'conflict', reason: 'changed-on-disk' });
    expect(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).toBe(theirs);
    expect((await saveFolderProject(b, { ...base(), name: 'Mine' }, st, { force: true })).status).toBe('saved');
    expect(JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).name).toBe('Mine');
  });
  it('conflicts when the file appears or disappears behind the app', async () => {
    const { b, dir } = await desktop('appear');
    fs.writeFileSync(path.join(dir, PROJECT_FILE), '{}');
    expect(await saveFolderProject(b, base(), emptyFolderState())).toMatchObject({ status: 'conflict', reason: 'appeared-on-disk' });
    const st = (await saveFolderProject(b, base(), emptyFolderState(), { force: true }) as any).state;
    fs.rmSync(path.join(dir, PROJECT_FILE));
    expect(await saveFolderProject(b, { ...base(), name: 'x' }, st)).toMatchObject({ status: 'conflict', reason: 'removed-on-disk' });
  });
  it('reload after an outside change picks up the new content and a fresh state', async () => {
    const { b, dir } = await desktop('reload');
    const st = (await saveFolderProject(b, base(), emptyFolderState()) as any).state;
    fs.writeFileSync(path.join(dir, PROJECT_FILE), JSON.stringify({ ...base(), fileGroups: {}, name: 'Pulled' }));
    const o = await openFolderProject(b) as any;
    expect(o.project.name).toBe('Pulled'); expect(o.state.hash).not.toBe(st.hash);
    expect((await saveFolderProject(b, { ...o.project, name: 'Pulled and edited' }, o.state)).status).toBe('saved');
  });
  it('invalid files are reported, never crash, and are never overwritten by open', async () => {
    for (const [content, msg] of [['not json', /not valid JSON/], ['{"format":"other"}', /not a Tarboush/], ['[]', /not a Tarboush/]] as const) {
      const { b, dir } = await desktop('bad'); fs.writeFileSync(path.join(dir, PROJECT_FILE), content);
      const o = await openFolderProject(b); expect(o.status).toBe('invalid'); expect((o as any).message).toMatch(msg);
      expect(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).toBe(content);
    }
  });
  it('a project.tcs in a subfolder is not the project; the chosen devices are saved with the project and come back on open', async () => {
    const { b, dir } = await desktop('nested'); fs.mkdirSync(path.join(dir, 'sub')); fs.writeFileSync(path.join(dir, 'sub', PROJECT_FILE), '{}');
    expect(await openFolderProject(b)).toEqual({ status: 'no-project' });
    await saveFolderProject(b, { ...base(), hostDevices: { mic: { m: { id: 'x', label: 'Desk mic' } } } } as TcsProject, emptyFolderState());
    expect(JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).hostDevices).toEqual({ mic: { m: { id: 'x', label: 'Desk mic' } } });
    expect(((await openFolderProject(b)) as any).project.hostDevices.mic.m.label).toBe('Desk mic');
  });
  it('desktop backend exposes the rootId the git calls use, after a pick', async () => {
    const { b } = await desktop('root'); expect(typeof b.rootId).toBe('string'); expect(b.rootId!.length).toBeGreaterThan(8);
  });
});

describe('read-only web folder', () => {
  const file = (rel: string, text: string) => Object.assign(new File([text], rel.split('/').pop()!), { webkitRelativePath: rel });
  it('can open a project but never saves', async () => {
    const b = webReadonlyBackend(async () => [file('p/project.tcs', serializeFolderProject(base(), 'T'))] as unknown as FileList); await b.pick();
    const o = await openFolderProject(b); expect(o.status).toBe('opened');
    expect(await saveFolderProject(b, base(), (o as any).state)).toEqual({ status: 'read-only' });
  });
  it('textHash differs for different text and is stable', () => { expect(textHash('a')).toBe(textHash('a')); expect(textHash('a')).not.toBe(textHash('b')); });
});

describe('real tree: sources are real files, not packed into project.tcs', () => {
  const withSources = (): TcsProject => ({ ...base(), fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){}' }, { name: 'util.h', content: '#pragma once' }] } } as TcsProject);
  it('first save puts files at src/<name> and keeps them out of project.tcs; reopen reads them back', async () => {
    const { b, dir } = await desktop('src');
    const r = await saveFolderProject(b, withSources(), emptyFolderState()) as any;
    expect(r.status).toBe('saved'); expect(r.project.sourceDirs).toEqual({ g: 'src' });
    expect(fs.readFileSync(path.join(dir, 'src/main.ino'), 'utf8')).toBe('void setup(){}');
    const pj = JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')); expect(pj.fileGroups).toEqual({}); expect(pj.sourceDirs).toEqual({ g: 'src' });
    expect(JSON.stringify(pj)).not.toContain('setup');
    const o = await openFolderProject(b) as any;
    expect(o.project.fileGroups.g.map((f: any) => f.name)).toEqual(['main.ino', 'util.h']);
  });
  it('several groups get their own folders', async () => {
    const { b, dir } = await desktop('multi');
    await saveFolderProject(b, { ...base(), fileGroups: { a: [{ name: 'x.c', content: '1' }], 'b c': [{ name: 'y.c', content: '2' }] } } as TcsProject, emptyFolderState());
    expect(fs.existsSync(path.join(dir, 'src/a/x.c'))).toBe(true); expect(fs.existsSync(path.join(dir, 'src/b-c/y.c'))).toBe(true);
  });
  it('writes only the files that changed; an outside edit to a changed file conflicts and nothing is written', async () => {
    const { b, dir } = await desktop('onlychanged');
    const first = await saveFolderProject(b, withSources(), emptyFolderState()) as any;
    const util = path.join(dir, 'src/util.h'); const mt = fs.statSync(util).mtimeMs;
    const edited = { ...first.project, fileGroups: { g: [{ name: 'main.ino', content: 'v2' }, { name: 'util.h', content: '#pragma once' }] } };
    const second = await saveFolderProject(b, edited, first.state) as any;
    expect(second.status).toBe('saved'); expect(fs.statSync(util).mtimeMs).toBe(mt);
    fs.writeFileSync(path.join(dir, 'src/main.ino'), 'edited in an editor');
    const third = await saveFolderProject(b, { ...edited, fileGroups: { g: [{ name: 'main.ino', content: 'v3' }, { name: 'util.h', content: 'changed too' }] } }, second.state) as any;
    expect(third.status).toBe('conflict'); expect(third.conflicts).toEqual([{ path: 'src/main.ino', reason: 'changed-on-disk' }]);
    expect(fs.readFileSync(util, 'utf8')).toBe('#pragma once'); expect(fs.readFileSync(path.join(dir, 'src/main.ino'), 'utf8')).toBe('edited in an editor');
  });
  it('a hostile sourceDirs entry in project.tcs is dropped on open', async () => {
    const { b, dir } = await desktop('hostile');
    fs.writeFileSync(path.join(dir, PROJECT_FILE), JSON.stringify({ ...base(), sourceDirs: { a: '../outside', b: '/etc', c: 'C:\\x', d: '.git/hooks', e: 'node_modules/x', ok: 'src' } }));
    const o = await openFolderProject(b) as any; expect(o.project.sourceDirs).toEqual({ ok: 'src' });
  });
});

describe('folder tree', () => {
  it('lists files and folders as they are, folders first, hides .git and node_modules', async () => {
    const { b, dir } = await desktop('tree');
    for (const f of ['src/main.ino', 'wiring/notes.txt', 'README.md', '.git/config', 'node_modules/x/i.js', 'wiring/deep/a.txt']) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x'); }
    const t = await listTree(b);
    expect(t.truncated).toBe(false);
    expect(t.nodes.map((n) => `${n.dir ? 'd' : 'f'}:${n.name}`)).toEqual(['d:src', 'd:wiring', 'f:README.md']);
    expect(t.nodes[1].children!.map((n) => n.path)).toEqual(['wiring/deep', 'wiring/notes.txt']);
  });
  it('edits in place with conflict detection; creates files and folders; refuses to overwrite', async () => {
    const { b, dir } = await desktop('edit');
    expect((await createFile(b, 'src/a.ino', 'one')).status).toBe('done');
    expect((await createFile(b, 'src/a.ino', 'two')).status).toBe('exists'); expect(fs.readFileSync(path.join(dir, 'src/a.ino'), 'utf8')).toBe('one');
    expect((await createDir(b, 'docs/images')).status).toBe('done'); expect(fs.statSync(path.join(dir, 'docs/images')).isDirectory()).toBe(true);
    const { hash } = await readFileWithHash(b, 'src/a.ino');
    expect(await saveFileChecked(b, 'src/a.ino', 'one', hash)).toMatchObject({ status: 'unchanged' });
    expect(await saveFileChecked(b, 'src/a.ino', 'three', hash)).toMatchObject({ status: 'saved' });
    expect(await saveFileChecked(b, 'src/a.ino', 'four', hash)).toEqual({ status: 'conflict', reason: 'changed-on-disk' });
    expect(fs.readFileSync(path.join(dir, 'src/a.ino'), 'utf8')).toBe('three');
    expect(await saveFileChecked(b, 'src/a.ino', 'four', hash, { force: true })).toMatchObject({ status: 'saved' });
  });
  it('rename and delete work, never overwrite, and keep .git and node_modules off limits', async () => {
    const { b, dir } = await desktop('ops');
    fs.mkdirSync(path.join(dir, 'a/sub'), { recursive: true }); fs.writeFileSync(path.join(dir, 'a/sub/f.txt'), '1'); fs.writeFileSync(path.join(dir, 'b.txt'), '2');
    expect((await renameEntry(b, 'b.txt', 'a/b.txt')).status).toBe('done'); expect(fs.existsSync(path.join(dir, 'a/b.txt'))).toBe(true);
    fs.writeFileSync(path.join(dir, 'c.txt'), '3'); expect((await renameEntry(b, 'c.txt', 'a/b.txt')).status).toBe('exists'); expect(fs.readFileSync(path.join(dir, 'a/b.txt'), 'utf8')).toBe('2');
    expect((await deleteEntry(b, 'a')).status).toBe('done'); expect(fs.existsSync(path.join(dir, 'a'))).toBe(false);
    for (const bad of ['.git', '.GIT/config', 'node_modules', '../x', '/etc/passwd', '']) {
      const r = await deleteEntry(b, bad); expect(r.status).toBe('error'); expect(await createFile(b, bad, 'x')).toMatchObject({ status: 'error' });
    }
    expect((await renameEntry(b, 'c.txt', '.git/c.txt')).status).toBe('error');
  });
  it('the picked root itself can never be deleted, renamed, or recreated: ".", "./", "a/.", and friends are refused', async () => {
    const { b, dir } = await desktop('root-guard'); fs.writeFileSync(path.join(dir, 'keep.txt'), 'k'); fs.mkdirSync(path.join(dir, 'a'));
    for (const bad of ['.', './', './/', './.', 'a/..', 'a/../.', '\\.', '.\\']) {
      expect((await deleteEntry(b, bad)).status).toBe('error'); expect(fs.existsSync(path.join(dir, 'keep.txt'))).toBe(true);
      expect((await renameEntry(b, bad, 'moved')).status).toBe('error'); expect((await renameEntry(b, 'a', bad)).status).toBe('error');
      expect((await createDir(b, bad)).status).toBe('error'); expect((await createFile(b, bad, 'x')).status).toBe('error');
    }
    expect(fs.existsSync(path.join(dir, 'keep.txt'))).toBe(true); expect(fs.existsSync(path.join(dir, 'a'))).toBe(true);
  });
  it('refuses to delete a folder that holds a nested .git, and the root is never deletable', async () => {
    const { b, dir } = await desktop('nested-git');
    fs.mkdirSync(path.join(dir, 'vendor/lib/.git'), { recursive: true }); fs.writeFileSync(path.join(dir, 'vendor/lib/.git/HEAD'), 'x');
    expect((await deleteEntry(b, 'vendor')).status).toBe('error'); expect(fs.existsSync(path.join(dir, 'vendor/lib/.git/HEAD'))).toBe(true);
    expect((await deleteEntry(b, '.')).status === 'error' || fs.existsSync(dir)).toBe(true); expect(fs.existsSync(dir)).toBe(true);
  });
  it('symlinks that point outside the root cannot be written through', async () => {
    const { b, dir } = await desktop('link'); const outside = fs.mkdtempSync(path.join(tmp, 'outside-'));
    try { fs.symlinkSync(outside, path.join(dir, 'esc')); } catch { return; }
    expect((await createFile(b, 'esc/pwn.txt', 'x')).status).toBe('error'); expect(fs.existsSync(path.join(outside, 'pwn.txt'))).toBe(false);
  });
  it('read-only web folder lists a tree but refuses every change', async () => {
    const f = (rel: string) => Object.assign(new File(['x'], rel.split('/').pop()!), { webkitRelativePath: rel });
    const b = webReadonlyBackend(async () => [f('p/src/a.ino'), f('p/README.md')] as unknown as FileList); await b.pick();
    expect((await listTree(b)).nodes.map((n) => n.name)).toEqual(['src', 'README.md']);
    for (const r of [await createFile(b, 'x', ''), await createDir(b, 'd'), await renameEntry(b, 'README.md', 'r'), await deleteEntry(b, 'README.md'), await saveFileChecked(b, 'README.md', 'y', null)]) expect(r).toEqual({ status: 'read-only' });
  });
});

describe('web File System Access backend', () => {
  // Minimal in-memory directory handles: enough for rename, which must keep binary bytes exactly.
  class FileH { kind = 'file' as const; constructor(public name: string, public data: Blob) {}
    async getFile() { return this.data; }
    async createWritable() { const self = this; return { async write(d: Blob | string) { self.data = typeof d === 'string' ? new Blob([d]) : d; }, async close() {} }; } }
  class DirH { kind = 'directory' as const; kids = new Map<string, FileH | DirH>(); constructor(public name: string) {}
    async getFileHandle(n: string, o?: { create?: boolean }) { let k = this.kids.get(n); if (!k && o?.create) { k = new FileH(n, new Blob([])); this.kids.set(n, k); } if (!(k instanceof FileH)) throw new Error('nf'); return k; }
    async getDirectoryHandle(n: string, o?: { create?: boolean }) { let k = this.kids.get(n); if (!k && o?.create) { k = new DirH(n); this.kids.set(n, k); } if (!(k instanceof DirH)) throw new Error('nf'); return k; }
    async removeEntry(n: string) { this.kids.delete(n); }
    async *entries() { for (const e of this.kids) yield e; } }
  it('rename keeps binary bytes exactly (no text round trip) and never overwrites', async () => {
    const root = new DirH('proj'); const bytes = new Uint8Array([0, 255, 128, 10, 13, 0xc3, 0x28, 1]);
    root.kids.set('logo.png', new FileH('logo.png', new Blob([bytes]))); root.kids.set('x.txt', new FileH('x.txt', new Blob(['x'])));
    const b = webFsBackend(async () => root as unknown as FileSystemDirectoryHandle); await b.pick();
    await b.rename('logo.png', 'images/logo2.png');
    const moved = await ((await (root.kids.get('images') as DirH).getFileHandle('logo2.png')).getFile());
    expect(new Uint8Array(await new Response(moved).arrayBuffer())).toEqual(bytes); expect(root.kids.has('logo.png')).toBe(false);
    await expect(b.rename('x.txt', 'images/logo2.png')).rejects.toThrow(/exists/i);
    for (const bad of ['.', './', 'a/..']) await expect(b.remove(bad)).rejects.toThrow();
  });
});
