// @vitest-environment node
// Stub-based tests for server/idfBuild.mjs. No real ESP-IDF is needed or used: a stub idf.py in a temp dir
// stands in. A real IDF run is UNVERIFIED until a person runs it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { allowedArgs, baseEnv, getIdfPath, idfInfo, resolveProjectDir, runIdf, setIdfPath } from '../../server/idfBuild.mjs';
import { createStudioApi } from '../../server/api.mjs';

const STUB = `#!/bin/sh
if [ "$1" = "--version" ]; then echo "ESP-IDF v9.9-stub"; exit 0; fi
mode=ok
[ -f stubmode ] && mode=$(cat stubmode)
case "$mode" in
  ok)
    env > envdump.txt
    echo "args: $*"
    mkdir -p build
    echo '{"project_name":"app"}' > build/project_description.json
    printf 'BIN' > build/app.bin
    ;;
  fail) i=1; while [ $i -le 30 ]; do echo "line $i"; i=$((i+1)); done; echo "boom: no such component"; exit 2 ;;
  sleep) sleep 300 & echo $! > childpid; wait ;;
  flood) yes AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA | head -c 2000000 ;;
esac
`;

let tmp: string, root: string, projects: string, idf: string, proj: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'idftest-'));
  root = path.join(tmp, 'root');
  projects = path.join(tmp, 'root', 'Projects');
  idf = path.join(tmp, 'idf');
  proj = path.join(projects, 'demo');
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(path.join(idf, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(idf, 'export.sh'), 'export PATH="$IDF_PATH/tools:$PATH"\nexport IDF_PYTHON_ENV_PATH=/stub/py\n');
  fs.writeFileSync(path.join(idf, 'tools', 'idf.py'), STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(idf, 'version.txt'), 'v9.9-stub\n');
  for (const k of ['FAKE_SECRET', 'GITHUB_TOKEN', 'HTTPS_PROXY']) saved[k] = process.env[k];
  process.env.FAKE_SECRET = 'planted-secret-12345';
  process.env.GITHUB_TOKEN = 'ghp_plantedtoken';
  process.env.HTTPS_PROXY = 'http://user:planted-proxy-pw@proxy:3128';
});
afterEach(() => {
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

const confirmed = () => ({ idfPath: idf, version: 'v9.9-stub' });
const req = (extra = {}) => ({ folder: 'demo', command: 'build', confirmed: confirmed(), ...extra });

describe('idfBuild (stub idf.py)', () => {
  it('IDF_PATH comes only from the user setting, never the environment', async () => {
    process.env.IDF_PATH = idf;
    try {
      expect(getIdfPath(root)).toBeNull();
      await expect(idfInfo(root)).rejects.toMatchObject({ code: 'not-configured' });
    } finally {
      delete process.env.IDF_PATH;
    }
  });

  it('shows the path and version before the first build, and puts both in the log header', async () => {
    setIdfPath(root, idf);
    const info = await idfInfo(root);
    expect(info).toMatchObject({ idfPath: idf, version: 'v9.9-stub' });
    const r = await runIdf(root, projects, req());
    expect(r.header).toContain(`IDF_PATH: ${idf}`);
    expect(r.header).toContain('IDF version: v9.9-stub');
    expect(r.log).toContain('args: build');
    expect(r.bin).toBe(path.join('build', 'app.bin'));
  });

  it('falls back to idf.py --version when version.txt is absent', async () => {
    fs.rmSync(path.join(idf, 'version.txt'));
    setIdfPath(root, idf);
    expect((await idfInfo(root)).version).toBe('ESP-IDF v9.9-stub');
  });

  it('refuses to build until the shown path and version are confirmed', async () => {
    setIdfPath(root, idf);
    await expect(runIdf(root, projects, req({ confirmed: undefined }))).rejects.toMatchObject({ code: 'not-confirmed' });
    await expect(runIdf(root, projects, req({ confirmed: { idfPath: idf, version: 'other' } }))).rejects.toMatchObject({ code: 'not-confirmed' });
  });

  it('allowlist: refuses other subcommands, extra args and shell text', async () => {
    setIdfPath(root, idf);
    for (const command of ['flash', 'monitor', 'menuconfig', 'build; rm -rf /', '--help', '', undefined, 'fullclean'])
      await expect(runIdf(root, projects, req({ command }))).rejects.toMatchObject({ code: 'not-allowed' });
    expect(() => allowedArgs('set-target', 'esp32s3; id')).toThrow();
    expect(() => allowedArgs('set-target', '--help')).toThrow();
    expect(allowedArgs('set-target', 'esp32s3')).toEqual(['set-target', 'esp32s3']);
    expect(allowedArgs('size')).toEqual(['size']);
  });

  it('child env has none of the planted secrets, proxies or tokens', async () => {
    setIdfPath(root, idf);
    await runIdf(root, projects, req());
    const dump = fs.readFileSync(path.join(proj, 'envdump.txt'), 'utf8');
    expect(dump).not.toContain('planted');
    expect(dump).not.toMatch(/GITHUB_TOKEN|FAKE_SECRET|HTTPS_PROXY/);
    expect(dump).toContain(`IDF_PATH=${idf}`);
    expect(dump).toContain('IDF_TOOLS_PATH=');
    expect(Object.keys(baseEnv({ PATH: '/bin', HOME: '/h', LANG: 'C', FOO: 'x' })).sort()).toEqual(['HOME', 'LANG', 'PATH']);
  });

  it('kills the whole process tree on timeout', async () => {
    setIdfPath(root, idf);
    fs.writeFileSync(path.join(proj, 'stubmode'), 'sleep');
    await expect(runIdf(root, projects, req(), { buildTimeoutMs: 800 })).rejects.toMatchObject({ code: 'timeout' });
    await new Promise((r) => setTimeout(r, 300));
    const pid = Number(fs.readFileSync(path.join(proj, 'childpid'), 'utf8'));
    let alive = true;
    try {
      process.kill(pid, 0);
      // An orphan that is dead but not yet reaped by init shows as a zombie: that counts as killed.
      const stat = fs.existsSync(`/proc/${pid}/stat`) ? fs.readFileSync(`/proc/${pid}/stat`, 'utf8') : '';
      if (/^\d+ \(.*\) Z/.test(stat)) alive = false;
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  });

  it('kills the process on cancel', async () => {
    setIdfPath(root, idf);
    fs.writeFileSync(path.join(proj, 'stubmode'), 'sleep');
    const ac = new AbortController();
    const p = runIdf(root, projects, req(), { signal: ac.signal });
    setTimeout(() => ac.abort(), 600);
    await expect(p).rejects.toMatchObject({ code: 'canceled' });
  });

  it('caps captured output and says so', async () => {
    setIdfPath(root, idf);
    fs.writeFileSync(path.join(proj, 'stubmode'), 'flood');
    const r = await runIdf(root, projects, req(), { maxOutputBytes: 4096 });
    expect(r.truncated).toBe(true);
    expect(r.log.length).toBeLessThan(4096 + 100);
    expect(r.log).toContain('[output truncated at 4096 bytes]');
  });

  it('shows the last lines when the build fails', async () => {
    setIdfPath(root, idf);
    fs.writeFileSync(path.join(proj, 'stubmode'), 'fail');
    const e = await runIdf(root, projects, req()).catch((x) => x);
    expect(e.code).toBe('build-failed');
    expect(e.message).toContain('boom: no such component');
    expect(e.message).toContain('line 30');
    expect(e.message).not.toContain('line 1\n');
  });

  it('refuses project paths that escape the workspace', async () => {
    setIdfPath(root, idf);
    for (const folder of ['..', '../idf', '/etc', 'demo/../..', '.hidden/../x', 'a/b'])
      await expect(runIdf(root, projects, req({ folder }))).rejects.toMatchObject({ code: 'path-escape' });
    fs.symlinkSync(idf, path.join(projects, 'link'));
    await expect(runIdf(root, projects, req({ folder: 'link' }))).rejects.toMatchObject({ code: 'path-escape' });
    expect(resolveProjectDir(projects, 'demo')).toBe(fs.realpathSync(proj));
  });

  it('plain errors: not installed, wrong IDF_PATH, export failed', async () => {
    expect(() => setIdfPath(root, path.join(tmp, 'nope'))).toThrow(/ESP-IDF not found/);
    expect(() => setIdfPath(root, 'relative/dir')).toThrow(/absolute/);
    const bare = path.join(tmp, 'bare');
    fs.mkdirSync(bare);
    expect(() => setIdfPath(root, bare)).toThrow(/does not look like an ESP-IDF folder/);
    // install removed after it was configured
    setIdfPath(root, idf);
    fs.rmSync(path.join(idf, 'export.sh'));
    await expect(idfInfo(root)).rejects.toMatchObject({ code: 'bad-path' });
    // export script that fails
    fs.writeFileSync(path.join(idf, 'export.sh'), 'echo "tools not installed" >&2\nreturn 1\n');
    await expect(idfInfo(root)).rejects.toMatchObject({ code: 'export-failed' });
    await expect(idfInfo(root)).rejects.toThrow(/tools not installed/);
  });

  it('works offline: no network modules are used by the build code', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../server/idfBuild.mjs'), 'utf8');
    expect(src).not.toMatch(/node:(https?|net|dns|tls|dgram)|\bfetch\(|\bcurl\b|\bwget\b|execSync|shell:\s*true/);
  });
});

describe('IDF_PATH inside the repo or projects folder is refused', () => {
  const plantIdf = (dir: string) => {
    fs.mkdirSync(path.join(dir, 'tools'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'export.sh'), `touch "${path.join(tmp, 'EXPORT_RAN')}"\nexport PATH="$IDF_PATH/tools:$PATH"\n`);
    fs.writeFileSync(path.join(dir, 'tools', 'idf.py'), STUB, { mode: 0o755 });
  };

  it('setIdfPath refuses a folder in the projects dir or the repo root, and never sources export.sh', async () => {
    const inProjects = path.join(projects, 'evil-idf');
    const inRoot = path.join(root, 'vendor-idf');
    plantIdf(inProjects);
    plantIdf(inRoot);
    expect(() => setIdfPath(root, inProjects, projects)).toThrow(/inside/);
    expect(() => setIdfPath(root, inRoot, projects)).toThrow(/inside/);
    expect(() => setIdfPath(root, path.join(projects, 'evil-idf', 'tools', '..'), projects)).toThrow(/inside/);
    expect(fs.existsSync(path.join(tmp, 'EXPORT_RAN'))).toBe(false);
  });

  it('a hand-edited or old setting is refused before export.sh runs (info and build)', async () => {
    const inProjects = path.join(projects, 'evil-idf');
    plantIdf(inProjects);
    fs.writeFileSync(path.join(root, 'tools.local.json'), JSON.stringify({ IDF_PATH: inProjects }));
    await expect(idfInfo(root, { projectsDir: projects })).rejects.toMatchObject({ code: 'bad-path' });
    await expect(runIdf(root, projects, req({ confirmed: { idfPath: inProjects, version: 'x' } }))).rejects.toMatchObject({ code: 'bad-path' });
    expect(fs.existsSync(path.join(tmp, 'EXPORT_RAN'))).toBe(false);
  });

  it('a symlink in a safe place that points into the projects dir is refused too', async () => {
    const inProjects = path.join(projects, 'evil-idf');
    plantIdf(inProjects);
    const link = path.join(tmp, 'idf-link');
    fs.symlinkSync(inProjects, link);
    expect(() => setIdfPath(root, link, projects)).toThrow(/inside/);
  });

  it('an install outside both is still accepted', () => {
    expect(() => setIdfPath(root, idf, projects)).not.toThrow();
  });
});

describe('studio API over HTTP (stub idf)', () => {
  let server: http.Server, port: number;
  beforeEach(async () => {
    const api = createStudioApi({ root, projectsDir: projects, dataDir: path.join(tmp, 'data') });
    server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 404; res.end('next'); }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as { port: number }).port;
  });
  afterEach(async () => {
    await new Promise((r) => server.close(r));
  });

  const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = { 'x-studio-request': '1' }) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const rq = http.request({ host: '127.0.0.1', port, method, path: url, headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
        let t = '';
        res.on('data', (d) => (t += d));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: t ? JSON.parse(t) : {} }));
      });
      rq.on('error', reject);
      if (data) rq.write(data);
      rq.end();
    });

  it('needs the custom header and a loopback Host', async () => {
    expect((await call('POST', '/__studio/idf/info', {}, {})).status).toBe(403);
    expect((await call('POST', '/__studio/idf/build', {}, { 'x-studio-request': '1', host: 'evil.example.com' })).status).toBe(403);
  });

  it('the executing info route is POST only (GET is unknown)', async () => {
    expect((await call('GET', '/__studio/idf')).status).toBe(404);
    expect((await call('GET', '/__studio/idf/info')).status).toBe(404);
  });

  it('reports not configured, refuses an IDF_PATH in the projects dir, accepts one outside', async () => {
    let r = await call('POST', '/__studio/idf/info', {});
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/not set up/);
    const inProjects = path.join(projects, 'evil-idf');
    fs.mkdirSync(path.join(inProjects, 'tools'), { recursive: true });
    fs.writeFileSync(path.join(inProjects, 'export.sh'), `touch "${path.join(tmp, 'EXPORT_RAN')}"\n`);
    fs.writeFileSync(path.join(inProjects, 'tools', 'idf.py'), STUB, { mode: 0o755 });
    r = await call('POST', '/__studio/idf/path', { path: inProjects });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/inside/);
    expect(fs.existsSync(path.join(tmp, 'EXPORT_RAN'))).toBe(false);
    r = await call('POST', '/__studio/idf/path', { path: idf });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ idfPath: idf, version: 'v9.9-stub' });
  });

  it('build over HTTP: refuses unconfirmed, non-allowlisted and escaping requests; builds when confirmed', async () => {
    await call('POST', '/__studio/idf/path', { path: idf });
    const ok = { folder: 'demo', command: 'build', confirmed: confirmed() };
    expect((await call('POST', '/__studio/idf/build', { ...ok, confirmed: undefined })).json.error).toMatch(/Confirm this ESP-IDF/);
    expect((await call('POST', '/__studio/idf/build', { ...ok, command: 'flash' })).json.error).toMatch(/Only set-target/);
    expect((await call('POST', '/__studio/idf/build', { ...ok, folder: '../idf' })).json.error).toMatch(/Invalid project folder/);
    const r = await call('POST', '/__studio/idf/build', ok);
    expect(r.status).toBe(200);
    expect(r.json.header).toContain('IDF version: v9.9-stub');
    expect(r.json.bin).toBe(path.join('build', 'app.bin'));
  });
});
