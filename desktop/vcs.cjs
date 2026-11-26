'use strict';
// Git for a chosen project folder, on isomorphic-git, in the main process.
// Rules: clone only from https://github.com; credentials only through onAuth (never in a URL, config or header we
// build by hand); push is fast-forward only and has no force argument; pull never overwrites work (conflicts are
// reported and nothing changes); every file operation is confined to the chosen root by rootFs.
const isoGit = require('isomorphic-git');
const nodeHttp = require('isomorphic-git/http/node');
const nodeFs = require('node:fs');
const path = require('node:path');
const { createRootFs } = require('./rootFs.cjs');
const { redactError, fsMessage, scrubPaths } = require('./redact.cjs');
const { resolveInside } = require('./folderRoot.cjs');

const MAX_DIFF_BYTES = 200 * 1024;

function isAllowedCloneUrl(u) {
  if (typeof u !== 'string' || u.length > 200) return false;
  return /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(\.git)?$/.test(u) && !/\/\.\.?(\.git)?$/.test(u) && !u.split('/').slice(3).some((seg) => seg === '.' || seg === '..' || seg === '.git');
}
const isGithubHttps = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'github.com' && !x.port && !x.username && !x.password; } catch { return false; } };
const defaultPolicy = { allowsClone: isAllowedCloneUrl, allowsAuth: isGithubHttps };

function branchNameOk(b) {
  if (typeof b !== 'string' || b.length < 1 || b.length > 100) return false;
  if (!/^[A-Za-z0-9._\/-]+$/.test(b)) return false;
  if (b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.endsWith('.') || b.endsWith('.lock')) return false;
  if (b.includes('..') || b.includes('//') || b === '@' || b.split('/').some((p) => p.startsWith('.') || p.endsWith('.lock'))) return false;
  return true;
}

function assertArgs(args, allowed, required) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid arguments.');
  for (const k of Object.keys(args)) if (!allowed.includes(k)) throw new Error(`Unknown argument: ${k}`);
  for (const k of required) if (typeof args[k] !== 'string' || !args[k]) throw new Error(`Missing argument: ${k}`);
}
function author(name, email) {
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\n\r<>\0]/.test(name)) throw new Error('A name is required (no line breaks or angle brackets).');
  if (typeof email !== 'string' || email.length > 200 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Error('A valid email address is required.');
  return { name: name.trim(), email };
}
const hasBlockedSegment = (rel) => rel.replace(/\\/g, '/').split('/').some((s) => ['.git', 'node_modules'].includes(s.toLowerCase()));

function friendly(e) {
  const code = e && e.code;
  const text = String((e && e.message) || '');
  if (code === 'HttpError' || /HTTP Error: (401|403)|\b40[13]\b/.test(text)) {
    if (/40[13]/.test(text)) return 'GitHub rejected the token, or it cannot access this repository. Check the token and its repository access.';
  }
  if (code === 'PushRejectedError') return 'The remote has new commits. Pull first, then push again.';
  if (code === 'NotFoundError' && /remote|ref|repository/i.test(text)) return 'Repository or branch not found.';
  return null;
}

function createVcs({ registry, getToken, urlPolicy = defaultPolicy, git = isoGit, http = nodeHttp, fs = nodeFs }) {
  const secrets = () => { const t = getToken(); return t ? [t] : []; };

  // The only way a credential leaves: onAuth, and only for a host the policy accepts. Every transport request is
  // checked against the same policy. Redirects are not followed at all (followRedirects: false), so a redirect to
  // another host is never requested; the git call fails with a plain error instead.
  const guardedHttp = {
    request: async (req) => {
      if (!urlPolicy.allowsAuth(req.url)) throw new Error('Blocked request to a host that is not allowed.');
      return http.request({ ...req, fetchOptions: { ...(req.fetchOptions || {}), followRedirects: false } });
    },
  };
  const auth = {
    onAuth: (url) => {
      const token = getToken();
      if (!token || !urlPolicy.allowsAuth(url)) return { cancel: true };
      return { username: 'x-access-token', password: token };
    },
    onAuthFailure: () => ({ cancel: true }),
  };

  const run = async (fn) => {
    try { return await fn(); } catch (e) {
      // A fixed sentence for known cases; otherwise the message with any absolute path removed. Never a raw fs error.
      const fixed = friendly(e) || fsMessage(e);
      const isFs = !!fsMessage(e);
      const base = fixed ? { message: fixed, code: isFs ? 'FsError' : e && e.code } : { message: scrubPaths(String((e && e.message) || 'unknown error')), code: e && e.code };
      const r = redactError(base, secrets());
      const err = new Error(r.message); err.code = r.code;
      throw err;
    }
  };
  const ctx = (rootId) => { const dir = registry.rootPath(rootId); return { dir, fs: createRootFs(dir) }; };

  const matrix = async (c) => (await git.statusMatrix({ fs: c.fs, dir: c.dir })).filter((r) => !(r[1] === 1 && r[2] === 1 && r[3] === 1) && !hasBlockedSegment(r[0]));
  const stateOf = ([, head, work, stage]) => (work === 0 ? 'deleted' : head === 0 ? (stage === 0 ? 'untracked' : 'added') : 'modified');
  const requireClean = async (c) => {
    if ((await matrix(c)).some((r) => stateOf(r) !== 'untracked')) throw new Error('You have uncommitted changes. Commit them first.');
  };
  const currentBranch = async (c) => { const b = await git.currentBranch({ fs: c.fs, dir: c.dir, fullname: false }); if (!b) throw new Error('No branch is checked out.'); return b; };

  return {
    clone: (args) => run(async () => {
      assertArgs(args, ['rootId', 'url'], ['rootId', 'url']);
      const c = ctx(args.rootId);
      if (!urlPolicy.allowsClone(args.url)) throw new Error('Only https://github.com/<owner>/<repo> repositories are allowed.');
      if (fs.readdirSync(c.dir).length > 0) throw new Error('The folder must be empty to clone into it.');
      try {
        await git.clone({ fs: c.fs, http: guardedHttp, dir: c.dir, url: args.url, depth: 1, ...auth }); // shallow: bounds disk use; a later pull deepens history on demand
      } catch (e) {
        for (const n of fs.readdirSync(c.dir)) fs.rmSync(path.join(c.dir, n), { recursive: true, force: true });
        throw e;
      }
      return { branch: await currentBranch(c) };
    }),

    status: (args) => run(async () => {
      assertArgs(args, ['rootId'], ['rootId']);
      const c = ctx(args.rootId);
      const files = (await matrix(c)).map((r) => ({ path: r[0], state: stateOf(r) })).sort((a, b) => (a.path < b.path ? -1 : 1));
      return { branch: await git.currentBranch({ fs: c.fs, dir: c.dir }) || null, files };
    }),

    diff: (args) => run(async () => {
      assertArgs(args, ['rootId', 'path'], ['rootId', 'path']);
      const c = ctx(args.rootId);
      if (hasBlockedSegment(args.path)) throw new Error('path is not allowed: .git and node_modules are off limits');
      const abs = resolveInside(c.dir, args.path);
      let after = ''; let before = '';
      try { const st = fs.statSync(abs); if (st.isFile()) after = fs.readFileSync(abs).subarray(0, MAX_DIFF_BYTES + 1).toString('latin1'); } catch { /* deleted */ }
      let afterBuf = Buffer.from(after, 'latin1');
      try {
        const oid = await git.resolveRef({ fs: c.fs, dir: c.dir, ref: 'HEAD' });
        const { blob } = await git.readBlob({ fs: c.fs, dir: c.dir, oid, filepath: args.path.replace(/\\/g, '/') });
        var beforeBuf = Buffer.from(blob);
      } catch { beforeBuf = Buffer.alloc(0); }
      const binary = [beforeBuf, afterBuf].some((b) => b.subarray(0, 8000).includes(0));
      if (binary) return { path: args.path, before: '', after: '', truncated: false, binary: true };
      const truncated = beforeBuf.length > MAX_DIFF_BYTES || afterBuf.length > MAX_DIFF_BYTES;
      before = beforeBuf.subarray(0, MAX_DIFF_BYTES).toString('utf8');
      afterBuf = fs.existsSync(abs) && fs.statSync(abs).isFile() ? fs.readFileSync(abs).subarray(0, MAX_DIFF_BYTES) : Buffer.alloc(0);
      return { path: args.path, before, after: afterBuf.toString('utf8'), truncated, binary: false };
    }),

    commit: (args) => run(async () => {
      assertArgs(args, ['rootId', 'message', 'name', 'email'], ['rootId', 'message', 'name', 'email']);
      const c = ctx(args.rootId);
      if (typeof args.message !== 'string' || !args.message.trim() || args.message.length > 5000) throw new Error('A commit message is required.');
      const who = author(args.name, args.email);
      const changed = await matrix(c);
      if (changed.length === 0) throw new Error('Nothing to commit.');
      for (const r of changed) {
        if (r[2] === 0) await git.remove({ fs: c.fs, dir: c.dir, filepath: r[0] });
        else await git.add({ fs: c.fs, dir: c.dir, filepath: r[0] });
      }
      const oid = await git.commit({ fs: c.fs, dir: c.dir, message: args.message.trim(), author: who, committer: who });
      return { oid };
    }),

    branches: (args) => run(async () => {
      assertArgs(args, ['rootId'], ['rootId']);
      const c = ctx(args.rootId);
      return { current: (await git.currentBranch({ fs: c.fs, dir: c.dir })) || null, branches: (await git.listBranches({ fs: c.fs, dir: c.dir })).sort() };
    }),

    checkout: (args) => run(async () => {
      assertArgs(args, ['rootId', 'branch', 'create'], ['rootId', 'branch']);
      if (args.create !== undefined && typeof args.create !== 'boolean') throw new Error('Invalid arguments.');
      const c = ctx(args.rootId);
      if (!branchNameOk(args.branch)) throw new Error('That is not a valid branch name.');
      await requireClean(c);
      const existing = await git.listBranches({ fs: c.fs, dir: c.dir });
      if (args.create) {
        if (existing.includes(args.branch)) throw new Error('That branch already exists.');
        await git.branch({ fs: c.fs, dir: c.dir, ref: args.branch, checkout: false });
      } else if (!existing.includes(args.branch)) throw new Error('No such branch.');
      await git.checkout({ fs: c.fs, dir: c.dir, ref: args.branch, force: false });
      return { current: args.branch };
    }),

    push: (args) => run(async () => {
      assertArgs(args, ['rootId'], ['rootId']);
      const c = ctx(args.rootId);
      const ref = await currentBranch(c);
      const r = await git.push({ fs: c.fs, http: guardedHttp, dir: c.dir, remote: 'origin', ref, remoteRef: ref, force: false, ...auth });
      if (!r || r.ok !== true) throw new Error(`The remote refused the push${r && r.error ? `: ${r.error}` : '.'}`);
      return { ok: true, branch: ref };
    }),

    pull: (args) => run(async () => {
      assertArgs(args, ['rootId', 'name', 'email'], ['rootId']);
      const c = ctx(args.rootId);
      const who = args.name !== undefined || args.email !== undefined ? author(args.name, args.email) : undefined;
      const ref = await currentBranch(c);
      await requireClean(c);
      await git.fetch({ fs: c.fs, http: guardedHttp, dir: c.dir, remote: 'origin', ref, singleBranch: true, tags: false, ...auth });
      try {
        const m = await git.merge({ fs: c.fs, dir: c.dir, ours: ref, theirs: `refs/remotes/origin/${ref}`, fastForward: true, abortOnConflict: true, author: who, committer: who });
        if (m.alreadyMerged) return { result: 'up-to-date' };
        await git.checkout({ fs: c.fs, dir: c.dir, ref, force: false });
        return { result: m.fastForward ? 'fast-forward' : 'merged' };
      } catch (e) {
        if (e && e.code === 'MergeConflictError') return { result: 'conflict', files: [...((e.data && e.data.filepaths) || [])].sort() };
        throw e;
      }
    }),
  };
}

module.exports = { createVcs, isAllowedCloneUrl, branchNameOk, defaultPolicy };
