// @vitest-environment node
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desktopBackend, webReadonlyBackend, type FolderBackend } from '../services/folderBackend';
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
  const ev = {}; const api = Object.fromEntries(['pick', 'list', 'read', 'write', 'scan'].map((k) => [k, (a?: unknown) => handlers.get(`folder:${k}`)!(ev, a)]));
  const b = desktopBackend(api); await b.pick(); return { b, dir };
}

describe('serialize', () => {
  it('is stable: key order does not matter, hostDevices is never written, ends with a newline', () => {
    const a = { ...base(), hostDevices: { camera: { b: { id: 'x', label: 'USB' } } } } as TcsProject;
    const b = Object.fromEntries(Object.entries(base()).reverse()) as unknown as TcsProject;
    const sa = serializeFolderProject(a, 'T'); const sb = serializeFolderProject(b, 'T');
    expect(sa).toBe(sb); expect(sa).not.toContain('hostDevices'); expect(sa.endsWith('}\n')).toBe(true);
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
    expect(r).toEqual({ status: 'conflict', reason: 'changed-on-disk' });
    expect(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).toBe(theirs);
    expect((await saveFolderProject(b, { ...base(), name: 'Mine' }, st, { force: true })).status).toBe('saved');
    expect(JSON.parse(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).name).toBe('Mine');
  });
  it('conflicts when the file appears or disappears behind the app', async () => {
    const { b, dir } = await desktop('appear');
    fs.writeFileSync(path.join(dir, PROJECT_FILE), '{}');
    expect(await saveFolderProject(b, base(), emptyFolderState())).toEqual({ status: 'conflict', reason: 'appeared-on-disk' });
    const st = (await saveFolderProject(b, base(), emptyFolderState(), { force: true }) as any).state;
    fs.rmSync(path.join(dir, PROJECT_FILE));
    expect(await saveFolderProject(b, { ...base(), name: 'x' }, st)).toEqual({ status: 'conflict', reason: 'removed-on-disk' });
  });
  it('reload after an outside change picks up the new content and a fresh state', async () => {
    const { b, dir } = await desktop('reload');
    const st = (await saveFolderProject(b, base(), emptyFolderState()) as any).state;
    fs.writeFileSync(path.join(dir, PROJECT_FILE), JSON.stringify({ ...base(), name: 'Pulled' }));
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
  it('a project.tcs inside .git or a subfolder is not the project; hostDevices in an old file is ignored on save', async () => {
    const { b, dir } = await desktop('nested'); fs.mkdirSync(path.join(dir, 'sub')); fs.writeFileSync(path.join(dir, 'sub', PROJECT_FILE), '{}');
    expect(await openFolderProject(b)).toEqual({ status: 'no-project' });
    await saveFolderProject(b, { ...base(), hostDevices: { mic: { m: { id: 'x', label: 'Desk mic' } } } } as TcsProject, emptyFolderState());
    expect(fs.readFileSync(path.join(dir, PROJECT_FILE), 'utf8')).not.toContain('Desk mic');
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
