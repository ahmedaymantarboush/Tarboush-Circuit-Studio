// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createStudioApi } from '../../server/api.mjs';

let server: http.Server;
let base = '';
let tmp = '';
let remote = '';

async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = { 'x-studio-request': '1' }) {
  const r = await fetch(base + '/__studio' + p, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: (await r.json()) as any };
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe' });
  remote = path.join(tmp, 'remote.git');
  git(tmp, 'init', '--bare', '-b', 'main', remote);
  const seed = path.join(tmp, 'seed');
  fs.mkdirSync(seed);
  git(seed, 'init', '-b', 'main');
  fs.writeFileSync(path.join(seed, 'project.tcs'), JSON.stringify({ name: 'Seed' }));
  git(seed, 'add', '-A');
  git(seed, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'seed');
  git(seed, 'remote', 'add', 'origin', remote);
  git(seed, 'push', 'origin', 'main');

  const api = createStudioApi({
    root: tmp,
    projectsDir: path.join(tmp, 'Projects'),
    dataDir: path.join(tmp, '.studio'),
    allowLocalRemotes: true,
  });
  server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('studio backend', () => {
  it('rejects calls without the app header', async () => {
    expect((await call('GET', '/tools', undefined, {})).status).toBe(403);
  });

  it('lists tools and persists a path override', async () => {
    const { json } = await call('GET', '/tools');
    const gitTool = json.tools.find((t: any) => t.id === 'git');
    expect(gitTool.path).toBeTruthy();
    const bad = await call('POST', '/tools', { id: 'git', path: '/nope/git' });
    expect(bad.status).toBe(400);
    const ok = await call('POST', '/tools', { id: 'git', path: gitTool.path });
    expect(ok.json.tools.find((t: any) => t.id === 'git').source).toBe('override');
    await call('POST', '/tools', { id: 'git', path: null });
  }, 20000); // GET /tools spawns tool probes; under a loaded gate (two shards at once) it once exceeded the 5000 ms default

  it('clones, saves, commits and pushes a project', async () => {
    expect((await call('POST', '/git/clone', { url: remote, folder: 'demo' })).json.folder).toBe('demo');
    expect((await call('GET', '/project?folder=demo')).json.project.name).toBe('Seed');

    await call('POST', '/project', { folder: 'demo', project: { name: 'Edited' } });
    const st = (await call('GET', '/git/status?folder=demo')).json;
    expect(st.branch).toBe('main');
    expect(st.changes.length).toBe(1);

    expect((await call('POST', '/git/commit', { folder: 'demo', message: 'edit' })).json.committed).toBe(true);
    expect((await call('GET', '/git/status?folder=demo')).json.ahead).toBe(1);
    expect((await call('POST', '/git/push', { folder: 'demo' })).json.pushed).toBe(true);
    expect(execFileSync('git', ['--git-dir', remote, 'log', '--format=%s', '-1']).toString().trim()).toBe('edit');
    expect((await call('POST', '/git/commit', { folder: 'demo', message: 'again' })).json.committed).toBe(false);
  });

  it('refuses unsafe folders and urls', async () => {
    expect((await call('POST', '/project', { folder: '../evil', project: {} })).status).toBe(400);
    expect((await call('POST', '/git/clone', { url: '--upload-pack=x' })).status).toBe(400);
    expect((await call('POST', '/git/clone', { url: 'ext::sh -c id' })).status).toBe(400);
  });

  it('never stores a token unless asked, and reports link state', async () => {
    await call('POST', '/git/token', { token: 'ghp_x' });
    expect((await call('GET', '/git/auth')).json).toMatchObject({ linked: true, source: 'session' });
    expect(fs.existsSync(path.join(tmp, '.studio', 'credentials.json'))).toBe(false);
    await call('POST', '/git/token', { token: null });
  });
});
