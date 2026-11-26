// @vitest-environment node
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require_ = createRequire(import.meta.url);
const { registerFolderIpc, CHANNELS } = require_('../../desktop/folderIpc.cjs');
const { createRegistry } = require_('../../desktop/folderRoot.cjs');

const GOOD = { senderFrame: { url: 'http://127.0.0.1:1/' } };
let tmp: string; let proj: string; let picked: string | null = null;
beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fipc-')));
  proj = path.join(tmp, 'proj'); fs.mkdirSync(path.join(proj, 'src'), { recursive: true }); fs.mkdirSync(path.join(proj, '.git'));
  fs.writeFileSync(path.join(proj, 'src', 'a.txt'), 'hello'); fs.writeFileSync(path.join(proj, '.git', 'config'), 'x');
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'top secret');
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function rig() {
  const handlers = new Map<string, (e: unknown, a: unknown) => Promise<any>>();
  const registry = createRegistry();
  const dialog = { showOpenDialog: async () => (picked ? { canceled: false, filePaths: [picked] } : { canceled: true, filePaths: [] }) };
  registerFolderIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: (e: any) => e?.senderFrame?.url?.startsWith('http://127.0.0.1:'), registry, dialog });
  const call = (c: string, a?: unknown, e: unknown = GOOD) => handlers.get(c)!(e, a);
  return { handlers, call, registry };
}

describe('folder IPC', () => {
  it('registers exactly the folder channels and no generic path or shell channel', () => {
    const { handlers } = rig();
    expect([...handlers.keys()].sort()).toEqual(['folder:list', 'folder:mkdir', 'folder:pick', 'folder:read', 'folder:remove', 'folder:rename', 'folder:scan', 'folder:write']);
    expect([...handlers.keys()].sort()).toEqual([...CHANNELS].sort());
  });
  it('only the app frame may call', async () => {
    const { call } = rig();
    for (const e of [{ senderFrame: { url: 'https://evil.example/' } }, {}, null, { senderFrame: null }]) {
      expect((await call('folder:pick', undefined, e)).ok).toBe(false);
    }
  });
  it('pick returns a root id and a folder name, never the absolute path; cancel returns null', async () => {
    const { call } = rig();
    picked = null; expect(await call('folder:pick')).toEqual({ ok: true, data: null });
    picked = proj; const r = await call('folder:pick');
    expect(r.ok).toBe(true); expect(Object.keys(r.data).sort()).toEqual(['name', 'rootId']); expect(r.data.name).toBe('proj');
    expect(JSON.stringify(r)).not.toContain(tmp);
  });
  it('list, read, write and scan work inside the picked root; the renderer cannot reach .git, node_modules or outside', async () => {
    const { call } = rig(); picked = proj; const { data: { rootId } } = await call('folder:pick');
    expect((await call('folder:list', { rootId })).data.map((e: any) => e.name).sort()).toEqual(['src']);
    expect((await call('folder:read', { rootId, path: 'src/a.txt' })).data).toBe('hello');
    expect((await call('folder:write', { rootId, path: 'src/b.txt', text: 'new' })).data).toEqual({ written: true });
    expect(fs.readFileSync(path.join(proj, 'src', 'b.txt'), 'utf8')).toBe('new');
    expect((await call('folder:scan', { rootId })).data.files.map((f: any) => f.path).sort()).toEqual(['src/a.txt', 'src/b.txt']);
    for (const p of ['.git/config', '../secret.txt', '/etc/passwd', 'C:\\Windows\\win.ini']) {
      const r = await call('folder:read', { rootId, path: p });
      expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain('top secret'); expect(JSON.stringify(r)).not.toContain(tmp);
    }
    expect((await call('folder:write', { rootId, path: '.git/config', text: 'pwn' })).ok).toBe(false);
    expect(fs.readFileSync(path.join(proj, '.git', 'config'), 'utf8')).toBe('x');
  });
  it('rejects unknown roots, extra keys, wrong types, prototype ids and a path argument on pick', async () => {
    const { call } = rig();
    for (const [c, a] of [['folder:read', { rootId: 'nope', path: 'a' }], ['folder:read', { rootId: '__proto__', path: 'a' }], ['folder:read', { rootId: 'r', path: 'a', extra: 1 }], ['folder:read', { rootId: 'r', path: 5 }], ['folder:read', null], ['folder:pick', { path: '/etc' }], ['folder:write', { rootId: 'r', path: 'a' }]] as const) {
      expect((await call(c, a)).ok).toBe(false);
    }
  });
  it('fs errors become generic messages: a missing file, a folder read as a file and a bad write never show a real path', async () => {
    const { call } = rig(); picked = proj; const { data: { rootId } } = await call('folder:pick');
    const missing = await call('folder:read', { rootId, path: 'src/nope.txt' });
    expect(missing).toEqual({ ok: false, error: { message: 'File or folder not found.' } });
    const asFile = await call('folder:read', { rootId, path: 'src' });
    expect(asFile.ok).toBe(false); expect(JSON.stringify(asFile)).not.toContain(tmp); expect(JSON.stringify(asFile)).not.toMatch(/ENOENT|EISDIR|\/tmp|\\/);
    const badWrite = await call('folder:write', { rootId, path: 'src', text: 'x' });
    expect(badWrite.ok).toBe(false); expect(JSON.stringify(badWrite)).not.toContain(tmp);
    const listMissing = await call('folder:list', { rootId, path: 'ghost' });
    expect(listMissing).toEqual({ ok: false, error: { message: 'File or folder not found.' } });
  });
  it('mkdir, remove and rename are confined to the root, refuse .git and node_modules, and never show a real path', async () => {
    const { call } = rig(); picked = proj; const { data: { rootId } } = await call('folder:pick');
    expect((await call('folder:mkdir', { rootId, path: 'newdir/inner' })).ok).toBe(true);
    for (const bad of ['../x', '/abs', '.git/x', 'a/node_modules/b', '', '.', './', './/']) {
      for (const r of [await call('folder:mkdir', { rootId, path: bad }), await call('folder:remove', { rootId, path: bad }), await call('folder:rename', { rootId, from: bad, to: 'z' }), await call('folder:rename', { rootId, from: 'newdir', to: bad })]) {
        expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain(tmp);
      }
    }
    expect(await call('folder:remove', { rootId, path: 'ghost' })).toEqual({ ok: false, error: { message: 'File or folder not found.' } });
    expect((await call('folder:remove', { rootId, path: 'newdir' })).ok).toBe(true);
    expect((await call('folder:rename', { rootId, from: 'x', to: 'y', extra: 1 })).ok).toBe(false);
  });
  it('safeMessage: unknown errors, even ones that embed a path, become a fixed sentence; our own validation messages pass', () => {
    const { safeMessage } = require_('../../desktop/folderIpc.cjs');
    expect(safeMessage(new Error(`something at ${proj}/x broke`))).toBe('Folder operation failed.');
    expect(safeMessage(Object.assign(new Error(`EACCES: permission denied, open '${proj}/x'`), { code: 'EACCES' }))).toBe('Permission denied.');
    expect(safeMessage(new Error('file too large'))).toBe('file too large');
    expect(safeMessage(new Error('path is outside the project root'))).toBe('path is outside the project root');
    expect(safeMessage(null)).toBe('Folder operation failed.');
  });
});
