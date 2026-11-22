// Git + GitHub plumbing. Uses the system (or bundled) git CLI; tokens are passed through
// git's environment config, never on the command line, and are scoped to the remote's origin.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { requireTool, resolveTool, TOOLS } from './tools.mjs';

const FOLDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function safeFolder(projectsDir, name) {
  if (!FOLDER_RE.test(name) || name.includes('..')) throw new Error('Invalid project folder name');
  return path.join(projectsDir, name);
}

export function parseRemote(url) {
  const u = String(url ?? '').trim();
  if (u.startsWith('-')) throw new Error('Invalid repository URL');
  const m = /^https:\/\/([^/\s]+)\/([^\s]+?)(?:\.git)?\/?$/.exec(u);
  if (m) return { url: u, origin: `https://${m[1]}`, name: m[2].split('/').pop() };
  const ssh = /^(?:ssh:\/\/)?git@([^:/\s]+)[:/]([^\s]+?)(?:\.git)?$/.exec(u);
  if (ssh) return { url: u, origin: null, name: ssh[2].split('/').pop() };
  throw new Error('Use an https://… or git@host:owner/repo URL');
}

export class GitService {
  /** @param {{root:string, projectsDir:string, dataDir:string, allowLocalRemotes?:boolean}} opts */
  constructor(opts) {
    this.opts = opts;
    this.memoryToken = null;
    this.credFile = path.join(opts.dataDir, 'credentials.json');
  }

  // ---- credentials -------------------------------------------------------
  setToken(token, remember) {
    this.memoryToken = token || null;
    if (remember && token) {
      fs.mkdirSync(this.opts.dataDir, { recursive: true });
      fs.writeFileSync(this.credFile, JSON.stringify({ token }), { mode: 0o600 });
    } else if (!token) {
      fs.rmSync(this.credFile, { force: true });
    }
  }

  async resolveToken() {
    if (this.memoryToken) return { token: this.memoryToken, source: 'session' };
    try {
      const t = JSON.parse(fs.readFileSync(this.credFile, 'utf8')).token;
      if (t) return { token: t, source: 'saved' };
    } catch {}
    const gh = resolveTool(this.opts.root, TOOLS.find((t) => t.id === 'gh'));
    if (gh.path) {
      try {
        const out = await run(gh.path, ['auth', 'token'], {});
        if (out.trim()) return { token: out.trim(), source: 'gh-cli' };
      } catch {}
    }
    return { token: null, source: 'none' };
  }

  async authStatus() {
    const { token, source } = await this.resolveToken();
    return { linked: Boolean(token), source, deviceFlowAvailable: Boolean(this.clientId()) };
  }

  clientId() {
    if (process.env.STUDIO_GITHUB_CLIENT_ID) return process.env.STUDIO_GITHUB_CLIENT_ID;
    try {
      return JSON.parse(fs.readFileSync(path.join(this.opts.root, 'studio.config.json'), 'utf8')).githubClientId;
    } catch {
      return undefined;
    }
  }

  /** GitHub OAuth device flow: step 1. Needs an OAuth App client id (no secret). */
  async deviceStart() {
    const clientId = this.clientId();
    if (!clientId) throw new Error('Set githubClientId in studio.config.json (or STUDIO_GITHUB_CLIENT_ID) to use browser sign-in, or paste a token instead.');
    const r = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, scope: 'repo' }),
    });
    return r.json();
  }

  /** Step 2: poll until the user approves. Returns {pending:true} until then. */
  async devicePoll(deviceCode) {
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: this.clientId(),
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
    const j = await r.json();
    if (j.access_token) {
      this.setToken(j.access_token, false);
      return { linked: true };
    }
    if (j.error === 'authorization_pending' || j.error === 'slow_down') return { pending: true };
    throw new Error(j.error_description || j.error || 'Sign-in failed');
  }

  // ---- git ---------------------------------------------------------------
  async git(args, { cwd, origin } = {}) {
    const gitPath = requireTool(this.opts.root, 'git');
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '' };
    const { token } = origin ? await this.resolveToken() : { token: null };
    if (token && origin) {
      const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
      env.GIT_CONFIG_COUNT = '1';
      env.GIT_CONFIG_KEY_0 = `http.${origin}/.extraheader`;
      env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${basic}`;
    }
    try {
      return await run(gitPath, args, { cwd, env });
    } catch (e) {
      const msg = String(e.message);
      if (/Authentication failed|could not read Username|terminal prompts disabled|403|404.*not found/i.test(msg) && origin) {
        throw new Error(token
          ? 'GitHub rejected the credentials (token needs "repo" scope for private repositories).'
          : 'This repository needs authentication. Link GitHub or paste a token.');
      }
      throw new Error(msg.replace(/AUTHORIZATION: basic [A-Za-z0-9+/=]+/g, 'AUTHORIZATION: ***'));
    }
  }

  async clone(url, folderName) {
    const local = this.opts.allowLocalRemotes && /^(file:\/\/|\/)/.test(String(url));
    const remote = local ? { url: String(url), origin: null, name: path.basename(String(url)).replace(/\.git$/, '') } : parseRemote(url);
    const folder = folderName || remote.name;
    const dest = safeFolder(this.opts.projectsDir, folder);
    if (fs.existsSync(dest)) throw new Error(`Folder "${folder}" already exists in Projects/`);
    fs.mkdirSync(this.opts.projectsDir, { recursive: true });
    await this.git(['clone', '--', remote.url, dest], { origin: remote.origin });
    return { folder };
  }

  async remoteOrigin(dir) {
    try {
      const url = (await this.git(['remote', 'get-url', 'origin'], { cwd: dir })).trim();
      return { url, origin: /^https:\/\/[^/]+/.exec(url)?.[0] ?? null };
    } catch {
      return { url: null, origin: null };
    }
  }

  async status(folder) {
    const dir = safeFolder(this.opts.projectsDir, folder);
    if (!fs.existsSync(path.join(dir, '.git'))) return { isRepo: false };
    const [branch, porcelain, remote] = await Promise.all([
      this.git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir }).catch(() => 'HEAD'),
      this.git(['status', '--porcelain'], { cwd: dir }),
      this.remoteOrigin(dir),
    ]);
    let ahead = 0;
    try {
      ahead = Number((await this.git(['rev-list', '--count', '@{u}..HEAD'], { cwd: dir })).trim());
    } catch {}
    return {
      isRepo: true,
      branch: branch.trim(),
      remote: remote.url,
      changes: porcelain.split('\n').filter(Boolean),
      ahead,
    };
  }

  async commit(folder, message) {
    const dir = safeFolder(this.opts.projectsDir, folder);
    if (!message?.trim()) throw new Error('Commit message required');
    await this.git(['add', '-A'], { cwd: dir });
    const identity = [];
    const email = await this.git(['config', 'user.email'], { cwd: dir }).catch(() => '');
    if (!email.trim()) identity.push('-c', 'user.name=Tarboush Circuit Studio', '-c', 'user.email=studio@users.noreply.local');
    try {
      await this.git([...identity, 'commit', '-m', message.trim()], { cwd: dir });
    } catch (e) {
      if (/nothing to commit/i.test(e.message)) return { committed: false };
      throw e;
    }
    return { committed: true };
  }

  async push(folder) {
    const dir = safeFolder(this.opts.projectsDir, folder);
    const { origin } = await this.remoteOrigin(dir);
    await this.git(['push', '-u', 'origin', 'HEAD'], { cwd: dir, origin });
    return { pushed: true };
  }

  async pull(folder) {
    const dir = safeFolder(this.opts.projectsDir, folder);
    const { origin } = await this.remoteOrigin(dir);
    await this.git(['pull', '--ff-only'], { cwd: dir, origin });
    return { pulled: true };
  }
}

function run(file, args, { cwd, env } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, env, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error((String(stderr) || String(stdout) || err.message).trim()));
      else resolve(String(stdout));
    });
  });
}
