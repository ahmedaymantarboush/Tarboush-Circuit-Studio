'use strict';
// Local folder import (main process). A root only comes from an explicit user pick (pickRoot);
// every later call carries (rootId, relativePath) and is validated to stay inside the root's real path.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SKIP_DIRS = new Set(['node_modules', '.git']);
const DEFAULTS = { maxFileBytes: 5 * 1024 * 1024, maxEntries: 5000, maxTotalBytes: 100 * 1024 * 1024 };

function invalid(msg) { return new Error(`invalid path: ${msg}`); }
function outside() { return new Error('path is outside the project root'); }

function isInside(rootReal, target) {
  const rel = path.relative(rootReal, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Returns the absolute real path for `rel` inside `root`, or throws. Works for paths that do not exist yet
// (the nearest existing ancestor is resolved through symlinks and must stay inside the root).
function resolveInside(root, rel) {
  if (typeof rel !== 'string' || typeof root !== 'string') throw invalid('not a string');
  if (rel === '' ) throw invalid('empty');
  if (rel.includes('\0')) throw invalid('NUL byte');
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm) || norm.startsWith('//')) throw outside();
  if (norm.split('/').some((seg) => seg === '..')) throw outside();
  const rootReal = fs.realpathSync(root);
  const joined = path.join(rootReal, ...norm.split('/').filter(Boolean));
  // resolve the longest existing prefix through symlinks, then re-append the not-yet-existing tail
  let existing = joined; const tail = [];
  while (!fs.existsSync(existing)) {
    tail.unshift(path.basename(existing));
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  const real = path.join(fs.realpathSync(existing), ...tail);
  if (!isInside(rootReal, real)) throw outside();
  return real;
}

// Case-insensitive on purpose: Windows and default macOS volumes treat `.GIT` and `.git` as the same folder.
function hasBlockedSegment(rel) {
  return String(rel).replace(/\\/g, '/').split('/').some((seg) => SKIP_DIRS.has(seg.toLowerCase()));
}
function rejectBlocked(rel) { if (hasBlockedSegment(rel)) throw new Error('path is not allowed: .git and node_modules are off limits'); }

function createRegistry(opts = {}) {
  const limits = { ...DEFAULTS, ...opts };
  const roots = new Map();
  const rootFor = (id) => { const r = roots.get(id); if (!r) throw new Error('unknown root'); return r; };
  // Mutations never target the root itself ("." and "./" resolve to it); that would delete or replace the whole project.
  const resolveBelowRoot = (id, rel) => {
    const p = resolveInside(rootFor(id), rel);
    if (p === fs.realpathSync(rootFor(id))) throw invalid('the project folder itself');
    return p;
  };
  const resolveOrRoot = (id, rel) => (rel === '' ? rootFor(id) : resolveInside(rootFor(id), rel));
  return {
    /** Main process only: the real path of a registered root. Never returned over IPC. */
    rootPath(id) { return rootFor(id); },
    register(dir) { const real = fs.realpathSync(dir); if (!fs.statSync(real).isDirectory()) throw invalid('not a directory'); const id = crypto.randomUUID(); roots.set(id, real); return id; },
    list(id, rel = '') {
      const dir = resolveOrRoot(id, rel);
      const out = [];
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(e.name.toLowerCase())) continue;
        if (out.length >= limits.maxEntries) break;
        out.push({ name: e.name, dir: e.isDirectory() });
      }
      return out;
    },
    // Import scan: walks the root (no symlinks, skips node_modules and .git) and stops at maxEntries files or maxTotalBytes.
    scan(id) {
      const rootDir = rootFor(id); const files = []; let total = 0; const stack = [''];
      while (stack.length) {
        const rel = stack.pop();
        for (const e of fs.readdirSync(path.join(rootDir, rel), { withFileTypes: true })) {
          if (SKIP_DIRS.has(e.name.toLowerCase()) || e.isSymbolicLink()) continue;
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) { stack.push(r); continue; }
          if (!e.isFile()) continue;
          const size = fs.statSync(path.join(rootDir, r)).size;
          if (files.length + 1 > limits.maxEntries) throw new Error('import too large: too many files');
          if (total + size > limits.maxTotalBytes) throw new Error('import too large: total size over the limit');
          total += size; files.push({ path: r, size });
        }
      }
      return { files, totalBytes: total };
    },
    read(id, rel) {
      rejectBlocked(rel);
      const p = resolveInside(rootFor(id), rel);
      if (fs.statSync(p).size > limits.maxFileBytes) throw new Error('file too large');
      return fs.readFileSync(p, 'utf8');
    },
    write(id, rel, text) {
      rejectBlocked(rel);
      if (typeof text !== 'string') throw invalid('content must be text');
      if (Buffer.byteLength(text) > limits.maxFileBytes) throw new Error('file too large');
      const target = resolveBelowRoot(id, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) throw Object.assign(new Error('is a directory'), { code: 'EISDIR' });
      fs.writeFileSync(target, text);
    },
    mkdir(id, rel) {
      rejectBlocked(rel);
      fs.mkdirSync(resolveBelowRoot(id, rel), { recursive: true });
    },
    // Deletes a file or a folder with everything in it. Refuses the root itself, and refuses a folder that
    // contains .git or node_modules anywhere inside (a nested repository is never deleted through this API).
    remove(id, rel) {
      rejectBlocked(rel);
      const p = resolveBelowRoot(id, rel);
      const st = fs.lstatSync(p);
      if (st.isDirectory()) {
        const stack = [p];
        while (stack.length) {
          const dir = stack.pop();
          for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (SKIP_DIRS.has(e.name.toLowerCase())) throw new Error('path is not allowed: .git and node_modules are off limits');
            if (e.isDirectory() && !e.isSymbolicLink()) stack.push(path.join(dir, e.name));
          }
        }
        fs.rmSync(p, { recursive: true });
      } else fs.unlinkSync(p);
    },
    rename(id, from, to) {
      rejectBlocked(from); rejectBlocked(to);
      const a = resolveBelowRoot(id, from); const b = resolveBelowRoot(id, to);
      if (!fs.existsSync(a)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      if (fs.existsSync(b)) throw Object.assign(new Error('exists'), { code: 'EEXIST' });
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.renameSync(a, b);
    },
  };
}

// Explicit user pick: the only way a root is created. `dialog` is Electron's dialog module (injected for tests).
async function pickRoot(registry, dialog, win) {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths || res.filePaths.length !== 1) return null;
  return { rootId: registry.register(res.filePaths[0]), name: path.basename(res.filePaths[0]) };
}

module.exports = { resolveInside, createRegistry, pickRoot, SKIP_DIRS };
