'use strict';
// IPC that serves the optional esp32sim engine (WASM + JIT module) to the app page. Two fixed channels, no arguments.
// The engine folder is chosen by main, never by the page. Only the two allow-listed file names are ever read; each is
// checked as a regular file (a symlink is refused), size-capped, and compared with the sha-256 recorded in install.json
// before its bytes leave this process. The page cannot pass a path or a name.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CHANNELS = ['esp32sim:status', 'esp32sim:engine'];
const ENGINE_FILES = ['esp32sim.wasm', 'jit.mjs'];
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;

// One open handle: O_NOFOLLOW refuses a link at open time, fstat on that same handle checks type and size, and the read
// is bounded by the cap (and by the size fstat reported), so nothing can swap or grow between the check and the read.
function readRegular(dir, name, cap) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(path.join(dir, name), flags);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error('not a regular file');
    if (st.size > cap) throw new Error('file too large');
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) {
      const n = fs.readSync(fd, buf, off, st.size - off, off);
      if (n === 0) break;
      off += n;
    }
    if (off !== st.size) throw new Error('short read');
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

function checkDir(dir) {
  const st = fs.lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('engine folder is not a plain directory');
}

/** Verified engine, or { installed:false } when anything is missing, changed, oversized or a link. Never throws. */
function loadEngine(dir) {
  try {
    checkDir(dir);
    const manifest = JSON.parse(readRegular(dir, 'install.json', MAX_MANIFEST_BYTES).toString('utf8'));
    const hashes = manifest && typeof manifest.files === 'object' && manifest.files ? manifest.files : {};
    const bytes = {};
    for (const name of ENGINE_FILES) {
      const want = hashes[name];
      if (typeof want !== 'string' || !/^[0-9a-f]{64}$/.test(want)) return { installed: false };
      const buf = readRegular(dir, name, MAX_BYTES);
      if (crypto.createHash('sha256').update(buf).digest('hex') !== want) return { installed: false };
      bytes[name] = buf;
    }
    const str = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
    return { installed: true, info: { installed: true, commit: str(manifest.commit), license: str(manifest.license), accuracyLabel: str(manifest.accuracyLabel) }, bytes };
  } catch {
    return { installed: false };
  }
}

function registerEsp32simIpc({ ipcMain, isAppFrame, engineDir }) {
  const guard = (event) => {
    let ok = false;
    try { ok = !!isAppFrame(event); } catch { ok = false; }
    if (!ok) throw new Error('Not allowed from this page.');
  };
  const noArgs = (args) => { if (args !== undefined) throw new Error('This call takes no arguments.'); };
  const impl = {
    'esp32sim:status': () => {
      const e = loadEngine(engineDir);
      return e.installed ? e.info : { installed: false };
    },
    'esp32sim:engine': () => {
      const e = loadEngine(engineDir);
      if (!e.installed) throw new Error('The esp32sim engine is not installed.');
      const w = e.bytes['esp32sim.wasm'];
      return { wasm: new Uint8Array(w.buffer, w.byteOffset, w.byteLength), jit: e.bytes['jit.mjs'].toString('utf8') };
    },
  };
  for (const channel of CHANNELS) {
    ipcMain.handle(channel, async (event, args) => {
      try {
        guard(event);
        noArgs(args);
        return { ok: true, data: impl[channel]() };
      } catch (e) {
        return { ok: false, error: { message: String((e && e.message) || 'Failed.') } };
      }
    });
  }
}

module.exports = { registerEsp32simIpc, CHANNELS, ENGINE_FILES };
