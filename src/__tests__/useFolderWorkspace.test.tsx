import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { desktopBackend, webReadonlyBackend, type FolderBackend } from '../services/folderBackend';
import { useFolderWorkspace, type FolderWorkspace } from '../hooks/useFolderWorkspace';
import { PROJECT_FILE } from '../services/folderProject';
import type { TcsProject } from '../types/circuit';
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const req = createRequire(import.meta.url);
const { createRegistry } = req('../../desktop/folderRoot.cjs');
const { registerFolderIpc } = req('../../desktop/folderIpc.cjs');

let tmp: string; let n = 0;
beforeAll(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fws-'))); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
afterEach(() => { document.body.innerHTML = ''; });
function backendFor(dir: string): FolderBackend {
  const handlers = new Map<string, (e: unknown, a: unknown) => Promise<any>>();
  registerFolderIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: () => true, registry: createRegistry(), dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [dir] }) } });
  return desktopBackend(Object.fromEntries(['pick', 'list', 'read', 'write', 'scan', 'mkdir', 'remove', 'rename'].map((k) => [k, (a?: unknown) => handlers.get(`folder:${k}`)!({}, a)])));
}
const proj = (over: Partial<TcsProject> = {}): TcsProject => ({ format: 'tarboush-project', version: 1, exportedAt: 'T', name: 'Blinker', boards: [], fileGroups: { g: [{ name: 'main.ino', content: 'v1' }] }, components: [], wires: [], activeBoardId: '', ...over } as TcsProject);

function rig(backend: FolderBackend, initial = proj(), copyBackend?: () => FolderBackend) {
  const out: { ws: FolderWorkspace; project: TcsProject; loaded: Array<[TcsProject, unknown, string[]]> } = { ws: null as never, project: initial, loaded: [] };
  const H = () => {
    const [project, setProject] = React.useState(initial);
    out.project = project;
    out.ws = useFolderWorkspace({ project, backend, copyBackend, onProjectLoaded: (p, notice, diag) => { out.loaded.push([p, notice, diag]); setProject(p); }, onProjectChange: setProject });
    return null;
  };
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<H />));
  return out;
}
const dir = (name: string) => { const d = path.join(tmp, `${name}-${n++}`); fs.mkdirSync(d, { recursive: true }); return d; };

describe('useFolderWorkspace', () => {
  it('starts closed; an empty folder reports no-project; save writes project.tcs and real source files; then it is clean', async () => {
    const d = dir('empty'); const r = rig(backendFor(d));
    expect(r.ws.status).toBe('closed'); expect(r.ws.rootId).toBeNull();
    await act(async () => { await r.ws.openFolder(); });
    expect(r.ws.status).toBe('no-project'); expect(r.ws.name).toBe(path.basename(d)); expect(typeof r.ws.rootId).toBe('string');
    await act(async () => { await r.ws.save(); });
    expect(r.ws.status).toBe('ready'); expect(fs.readFileSync(path.join(d, 'src/main.ino'), 'utf8')).toBe('v1');
    expect(JSON.parse(fs.readFileSync(path.join(d, PROJECT_FILE), 'utf8')).fileGroups).toEqual({});
    expect(r.ws.dirty).toBe(false); expect(r.ws.tree.map((x) => x.name)).toEqual(['src', 'project.tcs']);
    expect(r.project.sourceDirs).toEqual({ g: 'src' });
  });
  it('editing a source file through the hook updates the project, marks it dirty, and save writes only that file', async () => {
    const d = dir('edit'); const r = rig(backendFor(d));
    await act(async () => { await r.ws.openFolder(); }); await act(async () => { await r.ws.save(); });
    await act(async () => { await r.ws.openFile('src/main.ino'); });
    expect(r.ws.buffers['src/main.ino'].source).toEqual({ groupId: 'g', name: 'main.ino' });
    act(() => r.ws.editFile('src/main.ino', 'v2'));
    expect(r.project.fileGroups.g[0].content).toBe('v2'); expect(r.ws.dirty).toBe(true);
    await act(async () => { await r.ws.save(); });
    expect(fs.readFileSync(path.join(d, 'src/main.ino'), 'utf8')).toBe('v2'); expect(r.ws.dirty).toBe(false);
  });
  it('hands the skipped-file notes to the app so they can be shown, and counts them in the toast', async () => {
    const d = dir('notes'); const first = rig(backendFor(d));
    await act(async () => { await first.ws.openFolder(); }); await act(async () => { await first.ws.save(); });
    fs.rmSync(path.join(d, 'src'), { recursive: true, force: true });
    const second = rig(backendFor(d), proj({ name: 'other', fileGroups: {} }));
    await act(async () => { await second.ws.openFolder(); });
    expect(second.loaded).toHaveLength(1);
    expect(second.loaded[0][2].length).toBeGreaterThan(0);
    expect(second.loaded[0][1]).toEqual({ key: 'folderOpenedNotes', args: [second.loaded[0][2].length] });
  });
  it('opens an existing folder project and hands it to the app', async () => {
    const d = dir('existing'); const first = rig(backendFor(d));
    await act(async () => { await first.ws.openFolder(); }); await act(async () => { await first.ws.save(); });
    const second = rig(backendFor(d), proj({ name: 'other', fileGroups: {} }));
    await act(async () => { await second.ws.openFolder(); });
    expect(second.ws.status).toBe('ready'); expect(second.loaded).toHaveLength(1); expect(second.project.fileGroups.g[0].content).toBe('v1'); expect(second.project.name).toBe('Blinker');
    expect(second.loaded[0][1]).toEqual({ key: 'folderOpened' }); expect(second.loaded[0][2]).toEqual([]);
  });
  it('an outside edit makes save report a conflict and write nothing; reload brings the disk version', async () => {
    const d = dir('conf'); const r = rig(backendFor(d));
    await act(async () => { await r.ws.openFolder(); }); await act(async () => { await r.ws.save(); });
    fs.writeFileSync(path.join(d, 'src/main.ino'), 'from git');
    act(() => r.ws.editFile('src/main.ino', 'mine')); // not a buffer yet: source edit goes to project
    await act(async () => { await r.ws.save(); });
    expect(r.ws.conflict).toEqual({ scope: 'project', paths: [{ path: 'src/main.ino', reason: 'changed-on-disk' }] });
    expect(fs.readFileSync(path.join(d, 'src/main.ino'), 'utf8')).toBe('from git');
    await act(async () => { await r.ws.reload(); });
    expect(r.ws.conflict).toBeNull(); expect(r.project.fileGroups.g[0].content).toBe('from git'); expect(r.ws.dirty).toBe(false);
  });
  it('keep mine (force) overwrites after the user chose it', async () => {
    const d = dir('force'); const r = rig(backendFor(d));
    await act(async () => { await r.ws.openFolder(); }); await act(async () => { await r.ws.save(); });
    fs.writeFileSync(path.join(d, 'src/main.ino'), 'from git'); act(() => r.ws.editFile('src/main.ino', 'mine'));
    await act(async () => { await r.ws.save(); }); await act(async () => { await r.ws.save({ force: true }); });
    expect(fs.readFileSync(path.join(d, 'src/main.ino'), 'utf8')).toBe('mine'); expect(r.ws.conflict).toBeNull();
  });
  it('git changing files sets diskChanged and refreshes the tree but never replaces the project or discards edits', async () => {
    const d = dir('git'); const r = rig(backendFor(d));
    await act(async () => { await r.ws.openFolder(); }); await act(async () => { await r.ws.save(); });
    act(() => r.ws.editFile('src/main.ino', 'unsaved'));
    fs.mkdirSync(path.join(d, 'wiring')); fs.writeFileSync(path.join(d, 'wiring/notes.txt'), 'n');
    await act(async () => { r.ws.markDiskChanged(); });
    expect(r.ws.diskChanged).toBe(true); expect(r.ws.tree.map((x) => x.name)).toContain('wiring'); expect(r.project.fileGroups.g[0].content).toBe('unsaved'); expect(r.loaded).toHaveLength(0);
    await act(async () => { await r.ws.reload(); });
    expect(r.ws.diskChanged).toBe(false);
  });
  it('plain files: open, edit, save in place, conflict on outside change, create, rename, delete', async () => {
    const d = dir('files'); fs.mkdirSync(path.join(d, 'wiring')); fs.writeFileSync(path.join(d, 'wiring/notes.txt'), 'a');
    const r = rig(backendFor(d)); await act(async () => { await r.ws.openFolder(); });
    await act(async () => { await r.ws.openFile('wiring/notes.txt'); });
    act(() => r.ws.editFile('wiring/notes.txt', 'b')); expect(r.ws.dirtyFiles).toEqual(['wiring/notes.txt']);
    await act(async () => { await r.ws.saveFile('wiring/notes.txt'); }); expect(fs.readFileSync(path.join(d, 'wiring/notes.txt'), 'utf8')).toBe('b'); expect(r.ws.dirtyFiles).toEqual([]);
    fs.writeFileSync(path.join(d, 'wiring/notes.txt'), 'outside'); act(() => r.ws.editFile('wiring/notes.txt', 'c'));
    await act(async () => { await r.ws.saveFile('wiring/notes.txt'); });
    expect(r.ws.conflict).toEqual({ scope: 'file', paths: [{ path: 'wiring/notes.txt', reason: 'changed-on-disk' }] }); expect(fs.readFileSync(path.join(d, 'wiring/notes.txt'), 'utf8')).toBe('outside');
    await act(async () => { await r.ws.reloadFile('wiring/notes.txt'); }); expect(r.ws.buffers['wiring/notes.txt'].text).toBe('outside');
    await act(async () => { expect((await r.ws.newFile('docs/README.md', '# hi')).status).toBe('done'); expect((await r.ws.newFolder('images')).status).toBe('done'); });
    expect(r.ws.tree.map((x) => x.name)).toEqual(['docs', 'images', 'wiring']);
    await act(async () => { expect((await r.ws.rename('wiring/notes.txt', 'wiring/wiring-notes.txt')).status).toBe('done'); });
    expect(r.ws.buffers['wiring/notes.txt']).toBeUndefined();
    await act(async () => { expect((await r.ws.remove('wiring')).status).toBe('done'); }); expect(fs.existsSync(path.join(d, 'wiring'))).toBe(false);
    await act(async () => { expect((await r.ws.remove('.git')).status).toBe('error'); }); expect(r.ws.message).toMatch(/off limits/);
  });
  it('invalid project.tcs gives an error status and is not overwritten', async () => {
    const d = dir('bad'); fs.writeFileSync(path.join(d, PROJECT_FILE), 'nope'); const r = rig(backendFor(d));
    await act(async () => { await r.ws.openFolder(); });
    expect(r.ws.status).toBe('error'); expect(r.ws.message).toMatch(/not valid JSON/); expect(fs.readFileSync(path.join(d, PROJECT_FILE), 'utf8')).toBe('nope');
  });
  it('read-only web folder: opens and shows the tree, refuses every change with a plain message', async () => {
    const f = (rel: string, t: string) => Object.assign(new File([t], rel.split('/').pop()!), { webkitRelativePath: rel });
    const b = webReadonlyBackend(async () => [f('p/README.md', 'hi')] as unknown as FileList); const r = rig(b);
    await act(async () => { await r.ws.openFolder(); });
    expect(r.ws.writable).toBe(false); expect(r.ws.rootId).toBeNull(); expect(r.ws.tree.map((x) => x.name)).toEqual(['README.md']);
    await act(async () => { expect((await r.ws.newFile('x.txt')).status).toBe('read-only'); });
    expect(r.ws.message).toMatch(/only read folders/);
  });
  it('a cancelled pick changes nothing; no folder support says why', async () => {
    const b = backendFor(dir('cancel')); vi.spyOn(b, 'pick').mockResolvedValue(null); const r = rig(b);
    await act(async () => { await r.ws.openFolder(); }); expect(r.ws.status).toBe('closed');
    const none = { kind: 'none', writable: false, unavailableReason: 'Folders are not available in this browser.' } as unknown as FolderBackend; const r2 = rig(none);
    await act(async () => { await r2.ws.openFolder(); }); expect(r2.ws.message).toMatch(/not available/);
  });
  it('git filling an empty folder (clone into a folder with no project.tcs) still refreshes the tree and offers a reload that opens the project', async () => {
    const d = dir('clone'); const r = rig(backendFor(d), proj({ name: 'mine', fileGroups: {} }));
    await act(async () => { await r.ws.openFolder(); }); expect(r.ws.status).toBe('no-project');
    fs.mkdirSync(path.join(d, 'src')); fs.writeFileSync(path.join(d, 'src/a.ino'), 'x');
    fs.writeFileSync(path.join(d, PROJECT_FILE), JSON.stringify({ ...proj({ name: 'Cloned' }), fileGroups: {}, sourceDirs: { g: 'src' } }));
    await act(async () => { r.ws.markDiskChanged(); });
    expect(r.ws.diskChanged).toBe(true); expect(r.ws.tree.map((x) => x.name)).toEqual(['src', 'project.tcs']); expect(r.project.name).toBe('mine');
    await act(async () => { await r.ws.reload(); });
    expect(r.ws.status).toBe('ready'); expect(r.project.name).toBe('Cloned'); expect(r.project.fileGroups.g[0].name).toBe('a.ino');
  });
  it('save as copy writes the app project into a different folder, leaves the open folder and its conflict untouched', async () => {
    const d = dir('orig'); const copy = dir('copy');
    const r = rig(backendFor(d), proj(), () => backendFor(copy));
    await act(async () => { await r.ws.openFolder(); }); await act(async () => { await r.ws.save(); });
    fs.writeFileSync(path.join(d, 'src/main.ino'), 'from git'); act(() => r.ws.editFile('src/main.ino', 'mine'));
    await act(async () => { await r.ws.save(); }); expect(r.ws.conflict).not.toBeNull();
    let res: any; await act(async () => { res = await r.ws.saveProjectCopy(); });
    expect(res).toEqual({ status: 'saved', name: path.basename(copy) });
    expect(fs.readFileSync(path.join(copy, 'src/main.ino'), 'utf8')).toBe('mine'); expect(JSON.parse(fs.readFileSync(path.join(copy, PROJECT_FILE), 'utf8')).name).toBe('Blinker');
    expect(fs.readFileSync(path.join(d, 'src/main.ino'), 'utf8')).toBe('from git');
    expect(r.ws.conflict).not.toBeNull(); expect(r.ws.name).toBe(path.basename(d)); expect(r.project.fileGroups.g[0].content).toBe('mine');
  });
  it('save as copy refuses a folder that already has a project (including the open one) and a cancelled pick does nothing', async () => {
    const d = dir('same'); let target = d;
    const r = rig(backendFor(d), proj(), () => backendFor(target));
    await act(async () => { await r.ws.openFolder(); }); await act(async () => { await r.ws.save(); });
    let res: any; await act(async () => { res = await r.ws.saveProjectCopy(); });
    expect(res.status).toBe('conflict'); expect(res.paths.map((p: any) => p.path)).toContain(PROJECT_FILE);
    const other = dir('taken'); fs.writeFileSync(path.join(other, 'project.tcs'), 'theirs'); target = other;
    await act(async () => { res = await r.ws.saveProjectCopy(); }); expect(res.status).toBe('conflict'); expect(fs.readFileSync(path.join(other, 'project.tcs'), 'utf8')).toBe('theirs');
    const cancel = backendFor(dir('c')); vi.spyOn(cancel, 'pick').mockResolvedValue(null);
    const r2 = rig(backendFor(dir('o2')), proj(), () => cancel);
    await act(async () => { await r2.ws.openFolder(); }); await act(async () => { res = await r2.ws.saveProjectCopy(); }); expect(res).toEqual({ status: 'cancelled' });
  });
  it('save as copy in a read-only browser says so', async () => {
    const f = (rel: string) => Object.assign(new File(['x'], rel.split('/').pop()!), { webkitRelativePath: rel });
    const ro = webReadonlyBackend(async () => [f('p/a.txt')] as unknown as FileList);
    const r = rig(backendFor(dir('o3')), proj(), () => ro); await act(async () => { await r.ws.openFolder(); });
    let res: any; await act(async () => { res = await r.ws.saveProjectCopy(); }); expect(res).toEqual({ status: 'read-only' });
  });
});
