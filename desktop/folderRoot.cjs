'use strict';
// Local folder import (main process). A root only comes from an explicit user pick (pickRoot);
// every later call carries (rootId, relativePath) and is validated to stay inside the root's real path.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SKIP_DIRS = new Set(['node_modules', '.git']);
const DEFAULTS = { maxFileBytes: 5 * 1024 * 1024, maxEntries: 5000 };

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

function createRegistry(opts = {}) {
  const limits = { ...DEFAULTS, ...opts };
  const roots = new Map();
  const rootFor = (id) => { const r = roots.get(id); if (!r) throw new Error('unknown root'); return r; };
  const resolveOrRoot = (id, rel) => (rel === '' ? rootFor(id) : resolveInside(rootFor(id), rel));
  return {
    register(dir) { const real = fs.realpathSync(dir); if (!fs.statSync(real).isDirectory()) throw invalid('not a directory'); const id = crypto.randomUUID(); roots.set(id, real); return id; },
    list(id, rel = '') {
      const dir = resolveOrRoot(id, rel);
      const out = [];
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (out.length >= limits.maxEntries) break;
        out.push({ name: e.name, dir: e.isDirectory() });
      }
      return out;
    },
    read(id, rel) {
      const p = resolveInside(rootFor(id), rel);
      if (fs.statSync(p).size > limits.maxFileBytes) throw new Error('file too large');
      return fs.readFileSync(p, 'utf8');
    },
    write(id, rel, text) {
      if (typeof text !== 'string') throw invalid('content must be text');
      if (Buffer.byteLength(text) > limits.maxFileBytes) throw new Error('file too large');
      fs.writeFileSync(resolveInside(rootFor(id), rel), text);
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
