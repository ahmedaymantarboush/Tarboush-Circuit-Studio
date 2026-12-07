// In-app ROM downloader: the browser page asks the loopback server to fetch the pinned Espressif mask ROM, and the server does
// the download, the verification and the install. The page never names a URL, a file or a hash; it asks for one of two fixed
// names and reads progress back. Everything fails closed.
//
//   state(name)        { phase, bytes, total, message }   phase: absent | partial | downloading | present | failed
//   start(name)        begins or RESUMES a download, returns the state at once (never blocks); idempotent while running
//   whenSettled(name)  resolves when no download for that name is running (immediately when none is)
//
// Resumable: the archive is written to <rom>.tar.gz.part and a later start asks for the rest with an HTTP Range request. If the
// server ignores the range (200, not 206) the part file is restarted from zero rather than appended to. Verified: the archive
// SHA-256, the bounded unpack and each ELF's size, SHA-256 and structure are the ones pinned in engines/esp32sim/pin.json
// (desktop/esp32simRom.cjs), checked before anything is installed. Atomic: installRoms stages a temporary directory and renames
// it into place, so an interrupted or refused download leaves the previous install untouched and never a half-written ROM.
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rom = require('../desktop/esp32simRom.cjs');

/** The only two ROMs the page may ask for, by the same names the read endpoints use. */
export const ROM_FILES = Object.freeze({ 'rom-esp32s3': 'esp32s3_rev0_rom.elf', 'rom-esp32': 'esp32_rev300_rom.elf' });

const PART_SUFFIX = '.tar.gz.part';
const partPath = (romDir, name) => path.join(romDir, ROM_FILES[name] + PART_SUFFIX);

/** Writes all of `b`, looping over short writes; a write that makes no progress is an error, never a silent truncation. */
function writeAllSync(fd, b) {
  let off = 0;
  while (off < b.length) {
    const n = fs.writeSync(fd, b, off, b.length - off);
    if (!Number.isInteger(n) || n <= 0) throw new Error('ROM download write made no progress');
    off += n;
  }
}

/**
 * Real transport: https only, allow-listed hosts, bounded redirects, byte cap, an inactivity timeout and a wall-clock deadline
 * for the whole request. Resolves with the response (status, headers, body as an async iterator) and leaves reading to the
 * caller, so a caller that stops early can destroy the stream. `https` is the seam tests replace.
 */
function httpsGet(url, o) {
  return new Promise((resolve, reject) => {
    let done = false; let curReq = null; let curRes = null;
    const finish = (err, val) => {
      if (done) return;
      done = true; clearTimeout(deadline);
      try { if (err && curRes) curRes.destroy(); } catch { /* already gone */ }
      try { if (err && curReq) curReq.destroy(); } catch { /* already gone */ }
      if (err) reject(err); else resolve(val);
    };
    const deadline = setTimeout(() => finish(new Error('ROM download exceeded the total time limit')), o.totalMs ?? 300000);
    if (deadline.unref) deadline.unref();
    const step = (u, left) => {
      let p;
      try { p = new URL(u); } catch { finish(new Error('bad ROM download URL')); return; }
      if (p.protocol !== 'https:' || p.username || p.password || p.port || !o.hosts.includes(p.hostname)) { finish(new Error('ROM download host is not allowed')); return; }
      const req = https.get(p, { headers: o.headers ?? {}, timeout: o.timeoutMs ?? 30000 }, (res) => {
        if (done) { res.destroy(); return; }
        curRes = res;
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.destroy();
          if (left <= 0) { finish(new Error('too many redirects')); return; }
          let next;
          try { next = new URL(res.headers.location, p).href; } catch { finish(new Error('bad redirect')); return; }
          step(next, left - 1);
          return;
        }
        if (code !== 200 && code !== 206) { finish(new Error(`ROM download failed: HTTP ${code}`)); return; }
        const len = Number(res.headers['content-length']);
        if (Number.isFinite(len) && len > o.maxBytes) { finish(new Error('ROM download is larger than allowed')); return; }
        finish(null, { status: code, headers: res.headers, body: res });
      });
      curReq = req;
      req.on('timeout', () => finish(new Error('ROM download timed out')));
      req.on('error', (e) => finish(e));
    };
    step(url, 4);
  });
}

/** True when a failure means the bytes on disk are wrong, not merely incomplete: those are deleted instead of resumed. */
const bytesUnusable = (m) => /SHA-256|unpack|tar|archive|missing from|differs from the pinned|not a pinned|refused/i.test(m);

/**
 * The fetcher. `romDir` is where the verified ROMs live (the same folder the read endpoints serve), `romPolicy` is the romElfs
 * object of engines/esp32sim/pin.json, and `get` is the transport (tests inject one).
 */
export function createRomFetcher({ romDir, romPolicy, get = httpsGet }) {
  if (!romDir) throw new Error('a ROM folder is required');
  const policy = rom.validatePolicy(romPolicy);
  const jobs = new Map(); // name -> promise of the running job
  const info = new Map(); // name -> { bytes, total, message }
  let presentCache = { at: 0, seen: new Map() };

  /** Verified-present check, cached for a second so a progress poll does not hash 950 KB per tick. */
  const present = (name) => {
    const now = Date.now();
    if (now - presentCache.at > 1000) presentCache = { at: now, seen: new Map() };
    if (presentCache.seen.has(name)) return presentCache.seen.get(name);
    let ok = false;
    try { rom.loadRom(romDir, ROM_FILES[name], policy); ok = true; } catch { ok = false; }
    presentCache.seen.set(name, ok);
    return ok;
  };
  const set = (name, o) => { info.set(name, { ...(info.get(name) ?? {}), ...o }); };

  function state(name) {
    if (!Object.hasOwn(ROM_FILES, name)) return { ok: false, name: String(name), phase: 'unknown' };
    const cur = info.get(name) ?? {};
    if (jobs.has(name)) return { ok: true, name, phase: 'downloading', bytes: cur.bytes ?? 0, total: cur.total ?? null };
    const size = policy.files[ROM_FILES[name]].size;
    if (present(name)) return { ok: true, name, phase: 'present', bytes: size, total: size };
    let part = 0;
    try { part = fs.statSync(partPath(romDir, name)).size; } catch { part = 0; }
    if (cur.message) return { ok: true, name, phase: 'failed', bytes: part, total: cur.total ?? null, message: cur.message };
    return { ok: true, name, phase: part > 0 ? 'partial' : 'absent', bytes: part, total: cur.total ?? null };
  }

  async function run(name) {
    const file = ROM_FILES[name];
    const part = partPath(romDir, name);
    fs.mkdirSync(romDir, { recursive: true });
    let have = 0;
    try { have = fs.statSync(part).size; } catch { have = 0; }
    if (have > policy.tarball.maxBytes) { fs.rmSync(part, { force: true }); have = 0; }
    set(name, { bytes: have, total: null, message: undefined });
    const r = await get(rom.archiveUrl(policy), {
      headers: have > 0 ? { Range: `bytes=${have}-` } : {},
      maxBytes: policy.tarball.maxBytes, hosts: policy.hosts,
    });
    // A server that ignores the range answers 200 with the whole archive: start the file over, never append to what we have.
    const start = r.status === 206 ? have : 0;
    const len = Number(r.headers?.['content-length']);
    const total = Number.isFinite(len) && len > 0 ? start + len : null;
    set(name, { bytes: start, total });
    const fd = fs.openSync(part, start === 0 ? 'w' : 'a');
    let n = start;
    try {
      for await (const chunk of r.body) {
        n += chunk.length;
        if (n > policy.tarball.maxBytes) throw new Error('ROM download is larger than allowed');
        writeAllSync(fd, chunk);
        set(name, { bytes: n, total });
      }
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    // Verified before anything is installed, from the bytes on disk.
    const files = rom.extractRoms(fs.readFileSync(part), policy);
    rom.installRoms(romDir, files, policy);
    for (const nm of Object.keys(policy.files)) rom.loadRom(romDir, nm, policy);
    fs.rmSync(part, { force: true });
    presentCache = { at: 0, seen: new Map() };
    set(name, { bytes: policy.files[file].size, total: policy.files[file].size, message: undefined });
  }

  /** Begins or resumes a download. Returns the state now; the work continues on its own and `whenSettled` awaits it. */
  function start(name) {
    if (!Object.hasOwn(ROM_FILES, name)) throw new Error('not a ROM this app can fetch');
    if (present(name)) { set(name, { message: undefined }); return state(name); }
    if (jobs.has(name)) return state(name);
    set(name, { message: undefined });
    const job = run(name).catch((e) => {
      const message = String((e && e.message) || e || 'the ROM download failed').slice(0, 200);
      if (bytesUnusable(message)) fs.rmSync(partPath(romDir, name), { force: true });
      set(name, { message });
    }).finally(() => { jobs.delete(name); });
    jobs.set(name, job);
    return state(name);
  }

  const whenSettled = (name) => jobs.get(name) ?? Promise.resolve();

  return { state, start, whenSettled, archiveUrl: () => rom.archiveUrl(policy) };
}
