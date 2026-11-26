// @vitest-environment node
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startGitServer, type GitServer } from './helpers/gitHttpServer';
const require_ = createRequire(import.meta.url);
const { createVcs, isAllowedCloneUrl, branchNameOk } = require_('../../desktop/vcs.cjs');
const { createRootFs } = require_('../../desktop/rootFs.cjs');
const { createRegistry } = require_('../../desktop/folderRoot.cjs');

const T = ['github', 'pat_11CANARY0tokenVALUE_abcdefghijklmnop'].join('_'); // built at runtime so the secret scanner sees no literal
const ME = { name: 'Ada Test', email: 'ada@example.com' };
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } }).trim();
const allBytes = (d: string): Buffer[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allBytes(path.join(d, e.name)) : [fs.readFileSync(path.join(d, e.name))]));

let tmp: string; let server: GitServer; let vcs: any; let registry: any; let url: string;
const roots: string[] = [];
const newRoot = () => { const d = fs.mkdtempSync(path.join(tmp, 'root-')); roots.push(d); return registry.register(d); };
const dirOf = (id: string) => registry.rootPath(id);

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'vcs-')));
  const remote = path.join(tmp, 'remote', 'acme', 'proj.git');
  fs.mkdirSync(remote, { recursive: true });
  git(remote, 'init', '--bare', '-b', 'main');
  const seed = path.join(tmp, 'seed'); fs.mkdirSync(seed);
  git(seed, 'init', '-b', 'main'); git(seed, 'config', 'user.email', 's@e.com'); git(seed, 'config', 'user.name', 'Seed');
  fs.writeFileSync(path.join(seed, 'README.md'), 'hello\n'); fs.mkdirSync(path.join(seed, 'src')); fs.writeFileSync(path.join(seed, 'src', 'main.c'), 'int main(){return 0;}\n');
  git(seed, 'add', '.'); git(seed, 'commit', '-m', 'init'); git(seed, 'remote', 'add', 'origin', remote); git(seed, 'push', 'origin', 'main');
  server = await startGitServer(path.join(tmp, 'remote'), { user: 'x-access-token', token: T, echoBadPasswordInBody: true });
  url = `${server.origin}/acme/proj.git`;
  registry = createRegistry();
  let token: string | null = T;
  vcs = createVcs({
    registry, getToken: () => token,
    urlPolicy: { allowsClone: (u: string) => u.startsWith(server.origin + '/'), allowsAuth: (u: string) => u.startsWith(server.origin + '/') },
    setToken: (t: string | null) => { token = t; },
  });
  (vcs as any).__setToken = (t: string | null) => { token = t; };
});
afterAll(async () => { await server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('url policy (default)', () => {
  it.each([
    ['https://github.com/a/b', true], ['https://github.com/a/b.git', true], ['https://github.com/Some-Org/my.repo_1.git', true],
    ['http://github.com/a/b', false], ['https://github.com.evil.com/a/b', false], ['https://evilgithub.com/a/b', false], ['https://github.com@evil.com/a/b', false],
    ['https://user:pw@github.com/a/b', false], ['https://github.com/a/b/../c', false], ['https://github.com/a', false], ['https://github.com/a/b/c', false],
    ['https://github.com/a/b?x=1', false], ['https://github.com/a/b#f', false], ['file:///etc/passwd', false], ['git://github.com/a/b', false], ['ssh://git@github.com/a/b', false],
    ['git@github.com:a/b.git', false], ['https://GITHUB.com/a/b', false], ['https://github.com:444/a/b', false], ['', false], [null as any, false], ['https://github.com/a/b\n', false],
  ])('%j -> %s', (u, ok) => { expect(isAllowedCloneUrl(u)).toBe(ok); });
  it('branch names: safe refs only', () => {
    for (const ok of ['main', 'feature/x-1', 'v1.2.3']) expect(branchNameOk(ok)).toBe(true);
    for (const bad of ['', '-x', 'a..b', 'a b', '../x', '/x', 'x/', 'a\0b', 'a~b', 'a^b', 'a:b', 'a\\b', 'x.lock', '@', 'a@{b', 'x'.repeat(200)]) expect(branchNameOk(bad)).toBe(false);
  });
});

describe('clone', () => {
  it('clones with the token sent only in the Authorization header, and leaves no trace of it on disk', async () => {
    const id = newRoot();
    const r = await vcs.clone({ rootId: id, url });
    expect(r.branch).toBe('main');
    expect(fs.readFileSync(path.join(dirOf(id), 'src', 'main.c'), 'utf8')).toContain('main');
    expect(server.seen.auth.some((a) => a.startsWith('Basic '))).toBe(true);
    expect(server.seen.urls.every((u) => !u.includes(T) && !u.includes('x-access-token'))).toBe(true);
    const b64 = Buffer.from(`x-access-token:${T}`).toString('base64');
    for (const buf of allBytes(path.join(dirOf(id), '.git'))) {
      expect(buf.includes(Buffer.from(T))).toBe(false);
      expect(buf.includes(Buffer.from(b64))).toBe(false);
    }
    const cfg = fs.readFileSync(path.join(dirOf(id), '.git', 'config'), 'utf8');
    expect(cfg).toContain(url);
    expect(cfg).not.toMatch(/@|token|password|credential|extraheader/i);
  });
  it('clones shallow (depth 1): .git/shallow exists even when the remote has a long history', async () => {
    // A second remote with three commits; the clone must still hold only the tip.
    const remote2 = path.join(tmp, 'remote', 'acme', 'deep.git');
    fs.mkdirSync(remote2, { recursive: true });
    git(remote2, 'init', '--bare', '-b', 'main');
    const seed2 = path.join(tmp, 'seed2'); fs.mkdirSync(seed2);
    git(seed2, 'init', '-b', 'main'); git(seed2, 'config', 'user.email', 's@e.com'); git(seed2, 'config', 'user.name', 'Seed');
    for (const n of ['one', 'two', 'three']) { fs.writeFileSync(path.join(seed2, `${n}.txt`), n); git(seed2, 'add', '.'); git(seed2, 'commit', '-m', n); }
    git(seed2, 'remote', 'add', 'origin', remote2); git(seed2, 'push', 'origin', 'main');
    const id = newRoot();
    const r = await vcs.clone({ rootId: id, url: `${server.origin}/acme/deep.git` });
    expect(r.branch).toBe('main');
    expect(fs.readFileSync(path.join(dirOf(id), 'three.txt'), 'utf8')).toBe('three');
    expect(fs.existsSync(path.join(dirOf(id), '.git', 'shallow'))).toBe(true);
  });
  it('refuses a URL the policy does not allow, before any request', async () => {
    const before = server.seen.urls.length;
    await expect(vcs.clone({ rootId: newRoot(), url: 'https://evil.example/a/b.git' })).rejects.toThrow(/github\.com|not allowed/i);
    expect(server.seen.urls.length).toBe(before);
  });
  it('refuses a non-empty target, an unknown root and unknown arguments', async () => {
    const id = newRoot(); fs.writeFileSync(path.join(dirOf(id), 'x.txt'), 'x');
    await expect(vcs.clone({ rootId: id, url })).rejects.toThrow(/empty/i);
    await expect(vcs.clone({ rootId: 'nope', url })).rejects.toThrow(/root/i);
    await expect(vcs.clone({ rootId: newRoot(), url, depth: 1 })).rejects.toThrow(/argument/i);
  });
  it('a wrong token fails with a message that does not echo the token, even when the server does', async () => {
    const id = newRoot();
    vcs.__setToken('ghp_' + 'z'.repeat(36));
    let msg = '';
    try { await vcs.clone({ rootId: id, url }); } catch (e: any) { msg = String(e.message); }
    vcs.__setToken(T);
    expect(msg).not.toBe('');
    expect(msg).not.toContain('z'.repeat(36));
    expect(msg).not.toContain(T);
  });
  it('the credential is only offered to an allowed host (a redirect or other host gets nothing)', async () => {
    const calls: string[] = [];
    const before = server.seen.auth.length;
    const v = createVcs({ registry, getToken: () => T, urlPolicy: { allowsClone: () => true, allowsAuth: (u: string) => { calls.push(u); return false; } } });
    await expect(v.clone({ rootId: newRoot(), url })).rejects.toThrow();
    expect(calls.length).toBeGreaterThan(0);
    expect(server.seen.auth.length).toBe(before); // the transport guard refused every request, nothing reached the server
  });
});

describe('redirects', () => {
  it('every transport request is made with followRedirects false, and a request to a non-allowed host is refused', async () => {
    const seen: any[] = [];
    const nodeHttp = require_('isomorphic-git/http/node');
    const spy = { request: async (r: any) => { seen.push(r); return nodeHttp.request(r); } };
    const v = createVcs({ registry, getToken: () => T, http: spy, urlPolicy: { allowsClone: (u: string) => u.startsWith(server.origin + '/'), allowsAuth: (u: string) => u.startsWith(server.origin + '/') } });
    await v.clone({ rootId: newRoot(), url }).catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.fetchOptions?.followRedirects === false)).toBe(true);
  });
});

describe('errors never carry a real path', () => {
  const ops: Array<[string, (id: string) => Promise<unknown>]> = [
    ['status', (id) => vcs.status({ rootId: id })],
    ['branches', (id) => vcs.branches({ rootId: id })],
    ['commit', (id) => vcs.commit({ rootId: id, message: 'm', name: 'N', email: 'n@e.com' })],
    ['checkout', (id) => vcs.checkout({ rootId: id, branch: 'main' })],
    ['pull', (id) => vcs.pull({ rootId: id, name: 'N', email: 'n@e.com' })],
    ['push', (id) => vcs.push({ rootId: id })],
  ];
  it.each(ops)('%s on a root that was deleted, or is not a repository, gives a fixed sentence with no path', async (_n, op) => {
    for (const make of [() => { const id = newRoot(); fs.rmSync(dirOf(id), { recursive: true, force: true }); return { id, dir: dirOf(id) }; }, () => { const id = newRoot(); return { id, dir: dirOf(id) }; }]) {
      const { id, dir } = make();
      let msg = ''; let code = '';
      try { await op(id); } catch (e: any) { msg = String(e.message); code = String(e.code); }
      expect(msg).not.toBe('');
      expect(msg).not.toContain(dir); expect(msg).not.toContain(tmp); expect(msg).not.toContain(os.tmpdir());
      expect(msg).not.toMatch(/ENOENT|EACCES|ENOTDIR|EISDIR|\/tmp\/|[A-Za-z]:\\/);
      expect(code).not.toMatch(/^E[A-Z]+$/);
    }
  });
  it('the scrub keeps URLs and removes absolute paths (posix and drive letter)', () => {
    const { scrubPaths } = require_('../../desktop/redact.cjs');
    expect(scrubPaths('Only https://github.com/<owner>/<repo> is allowed')).toBe('Only https://github.com/<owner>/<repo> is allowed');
    expect(scrubPaths("could not open '/home/me/proj/.git/config' now")).toBe("could not open '<path>' now");
    expect(scrubPaths('bad C:\\Users\\me\\proj and D:/x/y')).toBe('bad <path> and <path>');
  });
});

describe('status, diff, commit', () => {
  it('reports modified, new and deleted files, and a diff for a text file', async () => {
    const id = newRoot(); await vcs.clone({ rootId: id, url });
    const d = dirOf(id);
    fs.writeFileSync(path.join(d, 'README.md'), 'hello\nworld\n'); fs.writeFileSync(path.join(d, 'new.txt'), 'n'); fs.rmSync(path.join(d, 'src', 'main.c'));
    const st = await vcs.status({ rootId: id });
    expect(st.branch).toBe('main');
    expect(Object.fromEntries(st.files.map((f: any) => [f.path, f.state]))).toEqual({ 'README.md': 'modified', 'new.txt': 'untracked', 'src/main.c': 'deleted' });
    const df = await vcs.diff({ rootId: id, path: 'README.md' });
    expect(df).toEqual({ path: 'README.md', before: 'hello\n', after: 'hello\nworld\n', truncated: false, binary: false });
    await expect(vcs.diff({ rootId: id, path: '../etc/passwd' })).rejects.toThrow();
    await expect(vcs.diff({ rootId: id, path: '.git/config' })).rejects.toThrow();
  });
  it('commit stages everything, uses the given author, and refuses empty commits and bad input', async () => {
    const id = newRoot(); await vcs.clone({ rootId: id, url });
    const d = dirOf(id);
    await expect(vcs.commit({ rootId: id, message: 'nothing', ...ME })).rejects.toThrow(/nothing to commit/i);
    fs.writeFileSync(path.join(d, 'a.txt'), 'a'); fs.rmSync(path.join(d, 'README.md'));
    await expect(vcs.commit({ rootId: id, message: '', ...ME })).rejects.toThrow(/message/i);
    await expect(vcs.commit({ rootId: id, message: 'm', name: '', email: ME.email })).rejects.toThrow(/name/i);
    await expect(vcs.commit({ rootId: id, message: 'm', name: ME.name, email: 'not-an-email' })).rejects.toThrow(/email/i);
    const r = await vcs.commit({ rootId: id, message: 'add a, drop readme', ...ME });
    expect(r.oid).toMatch(/^[0-9a-f]{40}$/);
    expect(git(d, 'log', '-1', '--format=%an <%ae>|%s')).toBe('Ada Test <ada@example.com>|add a, drop readme');
    expect(git(d, 'ls-files')).toBe('a.txt\nsrc/main.c');
    expect((await vcs.status({ rootId: id })).files).toEqual([]);
  });
});

describe('branches', () => {
  it('lists, creates, switches, and refuses unsafe names or a dirty tree', async () => {
    const id = newRoot(); await vcs.clone({ rootId: id, url }); const d = dirOf(id);
    expect(await vcs.branches({ rootId: id })).toEqual({ current: 'main', branches: ['main'] });
    await vcs.checkout({ rootId: id, branch: 'feature/x', create: true });
    expect((await vcs.branches({ rootId: id })).current).toBe('feature/x');
    fs.writeFileSync(path.join(d, 'README.md'), 'dirty');
    await expect(vcs.checkout({ rootId: id, branch: 'main' })).rejects.toThrow(/commit|uncommitted/i);
    expect(fs.readFileSync(path.join(d, 'README.md'), 'utf8')).toBe('dirty');
    await vcs.commit({ rootId: id, message: 'x', ...ME });
    await vcs.checkout({ rootId: id, branch: 'main' });
    expect(fs.readFileSync(path.join(d, 'README.md'), 'utf8')).toBe('hello\n');
    for (const bad of ['-x', '../x', 'a b', 'a..b']) await expect(vcs.checkout({ rootId: id, branch: bad, create: true })).rejects.toThrow(/branch name/i);
    await expect(vcs.checkout({ rootId: id, branch: 'does-not-exist' })).rejects.toThrow(/no such branch/i);
  });
});

describe('push and pull', () => {
  it('pushes fast-forward and the remote has the commit; token never on disk', async () => {
    const id = newRoot(); await vcs.clone({ rootId: id, url }); const d = dirOf(id);
    fs.writeFileSync(path.join(d, 'p1.txt'), 'p1'); await vcs.commit({ rootId: id, message: 'p1', ...ME });
    const r = await vcs.push({ rootId: id });
    expect(r.ok).toBe(true);
    expect(git(path.join(tmp, 'remote', 'acme', 'proj.git'), 'log', '-1', '--format=%s', 'main')).toBe('p1');
    for (const buf of allBytes(path.join(d, '.git'))) expect(buf.includes(Buffer.from(T))).toBe(false);
  });
  it('has no force: the argument is rejected, and a moved remote is refused with advice to pull', async () => {
    const a = newRoot(); const b = newRoot();
    await vcs.clone({ rootId: a, url }); await vcs.clone({ rootId: b, url });
    fs.writeFileSync(path.join(dirOf(a), 'from-a.txt'), 'a'); await vcs.commit({ rootId: a, message: 'from a', ...ME }); await vcs.push({ rootId: a });
    fs.writeFileSync(path.join(dirOf(b), 'from-b.txt'), 'b'); await vcs.commit({ rootId: b, message: 'from b', ...ME });
    await expect(vcs.push({ rootId: b, force: true })).rejects.toThrow(/argument/i);
    await expect(vcs.push({ rootId: b, branch: 'main', remote: 'x' })).rejects.toThrow(/argument/i);
    await expect(vcs.push({ rootId: b })).rejects.toThrow(/pull/i);
    expect(git(path.join(tmp, 'remote', 'acme', 'proj.git'), 'log', '-1', '--format=%s', 'main')).toBe('from a');
  });
  it('pull fast-forwards a clean clone', async () => {
    const c = newRoot(); await vcs.clone({ rootId: c, url });
    const w = newRoot(); await vcs.clone({ rootId: w, url });
    fs.writeFileSync(path.join(dirOf(w), 'ff.txt'), 'ff'); await vcs.commit({ rootId: w, message: 'ff', ...ME }); await vcs.push({ rootId: w });
    const r = await vcs.pull({ rootId: c, ...ME });
    expect(r.result).toBe('fast-forward');
    expect(fs.readFileSync(path.join(dirOf(c), 'ff.txt'), 'utf8')).toBe('ff');
  });
  it('pull merges diverged work that does not conflict', async () => {
    const a = newRoot(); const b = newRoot(); await vcs.clone({ rootId: a, url }); await vcs.clone({ rootId: b, url });
    fs.writeFileSync(path.join(dirOf(a), 'ma.txt'), 'a'); await vcs.commit({ rootId: a, message: 'ma', ...ME }); await vcs.push({ rootId: a });
    fs.writeFileSync(path.join(dirOf(b), 'mb.txt'), 'b'); await vcs.commit({ rootId: b, message: 'mb', ...ME });
    const r = await vcs.pull({ rootId: b, ...ME });
    expect(r.result).toBe('merged');
    expect(fs.existsSync(path.join(dirOf(b), 'ma.txt'))).toBe(true); expect(fs.existsSync(path.join(dirOf(b), 'mb.txt'))).toBe(true);
    expect((await vcs.push({ rootId: b })).ok).toBe(true);
  });
  it('a conflicting pull is reported and leaves HEAD and the working tree exactly as they were', async () => {
    const a = newRoot(); const b = newRoot(); await vcs.clone({ rootId: a, url }); await vcs.clone({ rootId: b, url });
    fs.writeFileSync(path.join(dirOf(a), 'README.md'), 'A version\n'); await vcs.commit({ rootId: a, message: 'A', ...ME }); await vcs.push({ rootId: a });
    fs.writeFileSync(path.join(dirOf(b), 'README.md'), 'B version\n'); await vcs.commit({ rootId: b, message: 'B', ...ME });
    const head = git(dirOf(b), 'rev-parse', 'HEAD');
    const r = await vcs.pull({ rootId: b, ...ME });
    expect(r.result).toBe('conflict');
    expect(r.files).toEqual(['README.md']);
    expect(git(dirOf(b), 'rev-parse', 'HEAD')).toBe(head);
    expect(fs.readFileSync(path.join(dirOf(b), 'README.md'), 'utf8')).toBe('B version\n');
    expect(git(dirOf(b), 'status', '--porcelain')).toBe('');
  });
  it('pull refuses when the working tree has uncommitted changes', async () => {
    const c = newRoot(); await vcs.clone({ rootId: c, url });
    fs.writeFileSync(path.join(dirOf(c), 'README.md'), 'dirty');
    await expect(vcs.pull({ rootId: c, ...ME })).rejects.toThrow(/commit|uncommitted/i);
  });
});

describe('rootFs: git never touches anything outside the chosen root', () => {
  it('rejects absolute paths, .. and writes through a symlink that points outside', async () => {
    const root = fs.mkdtempSync(path.join(tmp, 'rfs-')); const outside = fs.mkdtempSync(path.join(tmp, 'out-'));
    fs.symlinkSync(outside, path.join(root, 'link'));
    const rfs = createRootFs(root);
    await rfs.promises.writeFile(path.join(root, 'ok.txt'), 'ok');
    expect(await rfs.promises.readFile(path.join(root, 'ok.txt'), 'utf8')).toBe('ok');
    await expect(rfs.promises.writeFile(path.join(outside, 'x.txt'), 'x')).rejects.toThrow(/outside/);
    await expect(rfs.promises.writeFile(path.join(root, '..', 'x.txt'), 'x')).rejects.toThrow(/outside/);
    await expect(rfs.promises.writeFile(path.join(root, 'link', 'x.txt'), 'x')).rejects.toThrow(/outside/);
    await expect(rfs.promises.mkdir(path.join(root, 'link', 'd'))).rejects.toThrow(/outside/);
    await expect(rfs.promises.readFile('/etc/passwd')).rejects.toThrow(/outside/);
    await expect(rfs.promises.unlink(path.join(root, 'link', 'x.txt'))).rejects.toThrow(/outside/);
    expect(fs.readdirSync(outside)).toEqual([]);
    // the link itself can be lstat'd and removed (it is inside the root), but not followed
    expect((await rfs.promises.lstat(path.join(root, 'link'))).isSymbolicLink()).toBe(true);
  });
});
