'use strict';
// IPC that serves the optional esp32sim engine (WASM + JIT module) to the app page. Two fixed channels, no arguments.
// The engine folder is chosen by main, never by the page. Only the two allow-listed file names are ever read; each is
// checked as a regular file (a symlink is refused), size-capped, and compared with the sha-256 recorded in install.json
// before its bytes leave this process. The page cannot pass a path or a name.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { loadRom } = require('./esp32simRom.cjs');

const CHANNELS = ['esp32sim:status', 'esp32sim:engine', 'esp32sim:rom-esp32s3', 'esp32sim:rom-esp32'];
const ROM_S3_NAME = 'esp32s3_rev0_rom.elf'; // the only ROM the S3 channel serves; the page cannot name another
const ROM_CLASSIC_NAME = 'esp32_rev300_rom.elf'; // the only ROM the classic channel serves; the page cannot name another
const ENGINE_FILES = ['esp32sim.wasm', 'jit.mjs'];
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;

// Reading one engine file. Steps, in order:
//  1. lstat pre-check: a link, a FIFO, a device or a directory is refused before anything is opened, so open() cannot block.
//  2. open with O_NOFOLLOW (where the platform has it) and O_NONBLOCK, so a link or FIFO swapped in after the pre-check is
//     refused by the kernel or opens without waiting.
//  3. fstat on that same handle: it must be a regular file within the cap. Then a bounded read of exactly that size.
// Platform note: without O_NOFOLLOW (some Windows setups) a link swapped in between steps 1 and 2 is not refused at open
// time; the folder is app-owned, and the sha-256 check on the bytes actually read still rejects anything unexpected.
// `io` is the fs module; tests pass an instrumented copy.
function readRegular(dir, name, cap, io = fs) {
  const p = path.join(dir, name);
  const pre = io.lstatSync(p);
  if (pre.isSymbolicLink() || !pre.isFile()) throw new Error('not a regular file');
  const c = io.constants;
  const flags = c.O_RDONLY | (c.O_NOFOLLOW || 0) | (c.O_NONBLOCK || 0);
  const fd = io.openSync(p, flags);
  try {
    const st = io.fstatSync(fd);
    if (!st.isFile()) throw new Error('not a regular file');
    if (st.size > cap) throw new Error('file too large');
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) {
      const n = io.readSync(fd, buf, off, st.size - off, off);
      if (n === 0) break;
      off += n;
    }
    if (off !== st.size) throw new Error('short read');
    return buf;
  } finally {
    io.closeSync(fd);
  }
}

function checkDir(dir, io = fs) {
  const st = io.lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('engine folder is not a plain directory');
}

/** Verified engine, or { installed:false } when anything is missing, changed, oversized or a link. Never throws. */
function loadEngine(dir, io = fs) {
  try {
    checkDir(dir, io);
    const manifest = JSON.parse(readRegular(dir, 'install.json', MAX_MANIFEST_BYTES, io).toString('utf8'));
    const hashes = manifest && typeof manifest.files === 'object' && manifest.files ? manifest.files : {};
    const bytes = {};
    for (const name of ENGINE_FILES) {
      const want = hashes[name];
      if (typeof want !== 'string' || !/^[0-9a-f]{64}$/.test(want)) return { installed: false };
      const buf = readRegular(dir, name, MAX_BYTES, io);
      if (crypto.createHash('sha256').update(buf).digest('hex') !== want) return { installed: false };
      bytes[name] = buf;
    }
    const str = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
    return { installed: true, info: { installed: true, commit: str(manifest.commit), license: str(manifest.license), accuracyLabel: str(manifest.accuracyLabel) }, bytes };
  } catch {
    return { installed: false };
  }
}

// romDir and romPolicy are chosen by main (policy = the romElfs object of engines/esp32sim/pin.json). A ROM is served only when
// its size and SHA-256 match that policy; the page never supplies a path, a name or a hash.
function registerEsp32simIpc({ ipcMain, isAppFrame, engineDir, romDir, romPolicy }) {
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
      return { wasm: new Uint8Array(w.buffer, w.byteOffset, w.byteLength) };
    },
    'esp32sim:rom-esp32s3': () => {
      if (!romDir || !romPolicy) throw new Error('The ESP32-S3 ROM is not configured.');
      // Fixed, path-free words only: the raw error carries absolute host paths and errno text.
      let r;
      try { r = loadRom(romDir, ROM_S3_NAME, romPolicy); } catch (e) {
        throw new Error(e && e.code === 'ENOENT' ? 'The ESP32-S3 ROM is not installed.' : 'The ESP32-S3 ROM failed its check.');
      }
      return { rom: new Uint8Array(r.buffer, r.byteOffset, r.byteLength) };
    },
    'esp32sim:rom-esp32': () => {
      if (!romDir || !romPolicy) throw new Error('The classic ESP32 ROM is not configured.');
      // Fixed, path-free words only: the raw error carries absolute host paths and errno text.
      let r;
      try { r = loadRom(romDir, ROM_CLASSIC_NAME, romPolicy); } catch (e) {
        throw new Error(e && e.code === 'ENOENT' ? 'The classic ESP32 ROM is not installed.' : 'The classic ESP32 ROM failed its check.');
      }
      return { rom: new Uint8Array(r.buffer, r.byteOffset, r.byteLength) };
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

module.exports = { registerEsp32simIpc, loadEngine, CHANNELS, ENGINE_FILES };
