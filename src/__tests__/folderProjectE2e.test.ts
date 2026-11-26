// @vitest-environment node
// End to end on real pieces, no mocks: a local smart-HTTP git server, the real vcs, the real folder registry and IPC handlers,
// the real folder backend, project open/save and the tree. One folder is cloned, edited as a circuit project, committed, pushed,
// changed by a teammate, pulled, and saved again, and every step is checked on disk and in git.
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startGitServer, type GitServer } from './helpers/gitHttpServer';
import { desktopBackend } from '../services/folderBackend';
import { PROJECT_FILE, openFolderProject, saveFolderProject, serializeFolderProject } from '../services/folderProject';
import { createDir, createFile, deleteEntry, listTree, readFileWithHash, renameEntry, saveFileChecked } from '../services/folderTree';
import type { TcsProject } from '../types/circuit';
const req = createRequire(import.meta.url);
const { createVcs } = req('../../desktop/vcs.cjs');
const { createRegistry } = req('../../desktop/folderRoot.cjs');
const { registerFolderIpc } = req('../../desktop/folderIpc.cjs');

const T = ['github', 'pat_11E2ECANARY0tokenVALUE_abcdefghijklmnop'].join('_');
const ME = { name: 'Ada Test', email: 'ada@example.com' };
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } }).trim();

let tmp: string; let server: GitServer; let vcs: any; let url: string; let remote: string; let seed: string; let work: string;
let backend: ReturnType<typeof desktopBackend>;
const circuit = (): TcsProject => ({ format: 'tarboush-project', version: 1, exportedAt: '2026-01-01T00:00:00.000Z', name: 'Blinker', boards: [], fileGroups: {}, sourceDirs: { main: 'src' }, components: [], wires: [], activeBoardId: '' } as TcsProject);
const status = async () => (await vcs.status({ rootId: backend.rootId })).files.map((f: any) => `${f.state}:${f.path}`).sort();

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-')));
  remote = path.join(tmp, 'remote', 'acme', 'blinker.git'); fs.mkdirSync(remote, { recursive: true }); git(remote, 'init', '--bare', '-b', 'main');
  seed = path.join(tmp, 'seed'); fs.mkdirSync(seed); git(seed, 'init', '-b', 'main'); git(seed, 'config', 'user.email', 's@e.com'); git(seed, 'config', 'user.name', 'Seed');
  fs.mkdirSync(path.join(seed, 'src')); fs.mkdirSync(path.join(seed, 'wiring'));
  fs.writeFileSync(path.join(seed, PROJECT_FILE), serializeFolderProject(circuit(), '2026-01-01T00:00:00.000Z'));
  fs.writeFileSync(path.join(seed, 'src/main.ino'), 'void setup(){}\n'); fs.writeFileSync(path.join(seed, 'wiring/notes.txt'), 'LED on pin 2\n');
  git(seed, 'add', '.'); git(seed, 'commit', '-m', 'init'); git(seed, 'remote', 'add', 'origin', remote); git(seed, 'push', 'origin', 'main');
  server = await startGitServer(path.join(tmp, 'remote'), { user: 'x-access-token', token: T });
  url = `${server.origin}/acme/blinker.git`;
  const registry = createRegistry();
  vcs = createVcs({ registry, getToken: () => T, urlPolicy: { allowsClone: (u: string) => u.startsWith(server.origin + '/'), allowsAuth: (u: string) => u.startsWith(server.origin + '/') }, setToken: () => {} });
  work = path.join(tmp, 'work'); fs.mkdirSync(work);
  const handlers = new Map<string, (e: unknown, a: unknown) => Promise<any>>();
  registerFolderIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: () => true, registry, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [work] }) } });
  backend = desktopBackend(Object.fromEntries(['pick', 'list', 'read', 'write', 'scan', 'mkdir', 'remove', 'rename'].map((k) => [k, (a?: unknown) => handlers.get(`folder:${k}`)!({}, a)])));
});
afterAll(async () => { await server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('folder project, end to end with git', () => {
  let project: TcsProject; let state: any;
  it('pick an empty folder, clone into it, and open it as a project with its real tree', async () => {
    await backend.pick();
    expect((await openFolderProject(backend)).status).toBe('no-project');
    await vcs.clone({ rootId: backend.rootId, url });
    const o = await openFolderProject(backend) as any; expect(o.status).toBe('opened');
    project = o.project; state = o.state;
    expect(project.fileGroups.main.map((f: any) => f.name)).toEqual(['main.ino']); expect(project.fileGroups.main[0].content).toBe('void setup(){}\n');
    const t = await listTree(backend);
    expect(t.nodes.map((n) => n.path)).toEqual(['src', 'wiring', 'project.tcs']); expect(JSON.stringify(t)).not.toContain('.git');
    expect(await status()).toEqual([]);
  });
  it('saving an unchanged project changes nothing on disk and git sees no diff', async () => {
    const before = fs.readFileSync(path.join(work, PROJECT_FILE), 'utf8');
    const r = await saveFolderProject(backend, project, state); expect(r.status).toBe('unchanged');
    expect(fs.readFileSync(path.join(work, PROJECT_FILE), 'utf8')).toBe(before); expect(await status()).toEqual([]);
  });
  it('edits code and a plain file in place; git shows exactly those files as modified', async () => {
    project = { ...project, fileGroups: { main: [{ name: 'main.ino', content: 'void setup(){ pinMode(2, OUTPUT); }\n' }] } };
    const s = await saveFolderProject(backend, project, state) as any; expect(s.status).toBe('saved'); state = s.state;
    const notes = await readFileWithHash(backend, 'wiring/notes.txt');
    expect((await saveFileChecked(backend, 'wiring/notes.txt', 'LED on pin 2, 220 ohm\n', notes.hash)).status).toBe('saved');
    expect(await status()).toEqual(['modified:src/main.ino', 'modified:wiring/notes.txt']);
    expect(fs.readFileSync(path.join(work, PROJECT_FILE), 'utf8')).not.toContain('pinMode');
  });
  it('new file and folder show as untracked; rename and delete work; .git is never touched', async () => {
    expect((await createDir(backend, 'docs')).status).toBe('done'); expect((await createFile(backend, 'docs/README.md', '# Blinker\n')).status).toBe('done');
    expect((await renameEntry(backend, 'docs/README.md', 'docs/GUIDE.md')).status).toBe('done');
    expect((await createFile(backend, 'scratch.txt', 'tmp')).status).toBe('done'); expect((await deleteEntry(backend, 'scratch.txt')).status).toBe('done');
    expect(await status()).toEqual(['modified:src/main.ino', 'modified:wiring/notes.txt', 'untracked:docs/GUIDE.md']);
    expect((await deleteEntry(backend, '.git')).status).toBe('error'); expect(fs.existsSync(path.join(work, '.git/HEAD'))).toBe(true);
    expect((await deleteEntry(backend, '.')).status).toBe('error'); expect(fs.existsSync(path.join(work, 'src/main.ino'))).toBe(true);
  });
  it('commit and push: the remote has the committed files exactly', async () => {
    await vcs.commit({ rootId: backend.rootId, message: 'Blink on pin 2', ...ME });
    await vcs.push({ rootId: backend.rootId });
    expect(git(remote, 'show', 'main:src/main.ino')).toContain('pinMode(2, OUTPUT)'); expect(git(remote, 'show', 'main:docs/GUIDE.md')).toContain('# Blinker');
    expect(git(remote, 'log', '--format=%s', '-1')).toBe('Blink on pin 2'); expect(await status()).toEqual([]);
    expect(server.seen.urls.every((u) => !u.includes(T))).toBe(true);
  });
  it('a teammate pushes a change; pull brings it in; saving over it with a stale edit is a conflict, nothing is lost', async () => {
    git(seed, 'config', 'pull.rebase', 'false'); git(seed, 'pull', '-q', 'origin', 'main');
    fs.writeFileSync(path.join(seed, 'src/main.ino'), 'void setup(){ pinMode(3, OUTPUT); }\n'); git(seed, 'commit', '-qam', 'teammate: pin 3'); git(seed, 'push', '-q', 'origin', 'main');
    // the user types in the app before pulling (unsaved edit on the old text)
    const mine = { ...project, fileGroups: { main: [{ name: 'main.ino', content: 'void setup(){ /* my unsaved edit */ }\n' }] } };
    await vcs.pull({ rootId: backend.rootId, ...ME });
    expect(fs.readFileSync(path.join(work, 'src/main.ino'), 'utf8')).toContain('pinMode(3');
    const r = await saveFolderProject(backend, mine, state) as any;
    expect(r.status).toBe('conflict'); expect(r.conflicts).toEqual([{ path: 'src/main.ino', reason: 'changed-on-disk' }]);
    expect(fs.readFileSync(path.join(work, 'src/main.ino'), 'utf8')).toContain('pinMode(3');
    // reload from disk gives the pulled version and a fresh state; the next edit saves cleanly
    const o = await openFolderProject(backend) as any; expect(o.project.fileGroups.main[0].content).toContain('pinMode(3'); state = o.state; project = o.project;
    const next = { ...project, fileGroups: { main: [{ name: 'main.ino', content: o.project.fileGroups.main[0].content + '// ok\n' }] } };
    expect((await saveFolderProject(backend, next, state)).status).toBe('saved'); expect(await status()).toEqual(['modified:src/main.ino']);
  });
  it('the token never ends up in the folder or in .git', async () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(work)) expect(fs.readFileSync(f).includes(Buffer.from(T))).toBe(false);
  });
});
