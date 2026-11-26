'use strict';
// Bounded, verified acquisition of the Espressif mask ROM ELFs (Apache-2.0, esp-rom-elfs) the esp32sim engine boots from.
// Everything fails closed. The trust anchor is the policy recorded in engines/esp32sim/pin.json (release, archive SHA-256,
// and a SHA-256 plus exact size per ELF). A hash is never taken from the download, the archive or a cache manifest.
//
//   extractRoms(archive, policy)     compressed size cap -> archive SHA-256 -> bounded gunzip -> strict flat tar reader
//                                    -> per-ELF size + SHA-256 -> bounded ELF check. Nothing is parsed before the hash passes.
//   installRoms(dir, files, policy)  atomic: write a temp dir, rename it into place; a failure leaves the old install intact.
//   loadRom(dir, name, policy)       cache read: plain directory, regular file (no link), size cap, hash vs the POLICY, ELF check.
//   verifyUserRom(bytes, chip, pol)  a ROM the user picked: must be byte-identical to the pinned ROM for that chip.
//   downloadArchive(policy, get)     https only, host allow-list, bounded redirects, byte cap and timeout (get is injectable).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const EM_XTENSA = 94;
const ELF_LIMITS = { maxPhnum: 128, maxSegMem: 4 * 1024 * 1024, maxTotalMem: 16 * 1024 * 1024, maxShnum: 256 };
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Throws on a malformed ROM policy (the romElfs object of pin.json). Returns it unchanged. */
function validatePolicy(p) {
  const bad = (m) => { throw new Error(`esp32sim ROM policy: ${m}`); };
  if (!p || typeof p !== 'object') bad('missing');
  if (p.license !== 'Apache-2.0') bad('license must be Apache-2.0');
  if (!/^\d{8}$/.test(p.release || '')) bad('release must be a date tag like 20260528');
  const t = p.tarball;
  if (!t || !HASH_RE.test(t.sha256 || '')) bad('tarball.sha256 missing');
  for (const k of ['maxBytes', 'expandedMaxBytes']) if (!Number.isInteger(t[k]) || t[k] <= 0 || t[k] > 64 * 1024 * 1024) bad(`tarball.${k} must be 1..64 MiB`);
  if (!Array.isArray(p.hosts) || !p.hosts.length || p.hosts.some((h) => !/^[a-z0-9.-]+$/.test(h))) bad('hosts must be a list of host names');
  if (!p.files || typeof p.files !== 'object' || !Object.keys(p.files).length) bad('files missing');
  const chips = new Set();
  for (const [name, f] of Object.entries(p.files)) {
    if (!NAME_RE.test(name) || !name.endsWith('.elf')) bad(`bad file name ${name}`);
    if (!HASH_RE.test(f.sha256 || '')) bad(`${name}: sha256 missing`);
    if (!Number.isInteger(f.size) || f.size <= 0 || f.size > 8 * 1024 * 1024) bad(`${name}: size must be 1 byte..8 MiB`);
    if (f.machine !== EM_XTENSA) bad(`${name}: only Xtensa ROMs are allow-listed`);
    if (typeof f.chip !== 'string' || !/^[a-z0-9]+$/.test(f.chip) || chips.has(f.chip)) bad(`${name}: chip missing or duplicated`);
    chips.add(f.chip);
  }
  return p;
}

/** Bounded structural check of a 32-bit little-endian executable ELF for the expected machine. Throws; returns a summary. */
function validateElf(buf, machine) {
  const bad = (m) => { throw new Error(`ROM ELF refused: ${m}`); };
  if (buf.length < 52) bad('too short');
  if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) bad('not an ELF file');
  if (buf[4] !== 1 || buf[5] !== 1) bad('not 32-bit little-endian');
  if (buf.readUInt16LE(16) !== 2) bad('not an executable');
  if (buf.readUInt16LE(18) !== machine) bad('wrong machine');
  const phoff = buf.readUInt32LE(28), shoff = buf.readUInt32LE(32);
  const phentsize = buf.readUInt16LE(42), phnum = buf.readUInt16LE(44), shentsize = buf.readUInt16LE(46), shnum = buf.readUInt16LE(48);
  if (phnum > ELF_LIMITS.maxPhnum) bad('too many program headers');
  if (phnum > 0) {
    if (phentsize !== 32) bad('bad program header size');
    if (phoff + phnum * 32 > buf.length) bad('program headers outside the file');
  }
  let total = 0;
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * 32;
    const type = buf.readUInt32LE(o), off = buf.readUInt32LE(o + 4), filesz = buf.readUInt32LE(o + 16), memsz = buf.readUInt32LE(o + 20);
    if (type !== 1) continue;
    if (filesz > memsz) bad('segment file size above memory size');
    if (memsz > ELF_LIMITS.maxSegMem) bad('segment too large');
    if (off + filesz > buf.length) bad('segment outside the file');
    total += memsz;
    if (total > ELF_LIMITS.maxTotalMem) bad('segments too large in total');
  }
  if (shnum > ELF_LIMITS.maxShnum) bad('too many sections');
  if (shnum > 0) {
    if (shentsize !== 40) bad('bad section header size');
    if (shoff + shnum * 40 > buf.length) bad('section headers outside the file');
  }
  return { segments: phnum, memBytes: total };
}

const octal = (b) => {
  const s = b.toString('latin1').replace(/\0.*$/s, '').trim();
  if (!/^[0-7]{1,12}$/.test(s)) throw new Error('bad tar number');
  return parseInt(s, 8);
};

/** Strict reader for a flat ustar archive of regular files. Any link, directory, extension header, odd name or surprise refuses the whole archive. */
function readFlatTar(tar, wanted, maxEntry) {
  const out = new Map();
  let p = 0, entries = 0;
  const zero = (o) => { for (let i = 0; i < 512; i++) if (tar[o + i] !== 0) return false; return true; };
  for (;;) {
    if (p + 512 > tar.length) throw new Error('archive ends without a tar terminator');
    if (zero(p)) {
      if (p + 1024 > tar.length || !zero(p + 512)) throw new Error('bad tar terminator');
      for (let i = p + 1024; i < tar.length; i++) if (tar[i] !== 0) throw new Error('data after the tar terminator');
      return out;
    }
    if (++entries > 256) throw new Error('too many archive entries');
    const h = tar.subarray(p, p + 512);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    if (octal(h.subarray(148, 156)) !== sum) throw new Error('bad tar header checksum');
    const rawName = h.subarray(0, 100).toString('latin1').replace(/\0.*$/s, '');
    const prefix = h.subarray(345, 500).toString('latin1').replace(/\0.*$/s, '');
    const type = String.fromCharCode(h[156] || 48);
    if (prefix) throw new Error('tar name prefix is not allowed');
    if (type !== '0') throw new Error(`tar entry type ${JSON.stringify(type)} is not allowed (only regular files)`);
    if (!NAME_RE.test(rawName)) throw new Error('archive entry name is not a plain file name');
    const size = octal(h.subarray(124, 136));
    if (size > maxEntry) throw new Error(`archive entry ${rawName} is too large`);
    const body = p + 512;
    if (body + size > tar.length) throw new Error('archive entry runs past the end');
    if (out.has(rawName)) throw new Error(`duplicate archive entry ${rawName}`);
    if (wanted.has(rawName)) out.set(rawName, Buffer.from(tar.subarray(body, body + size)));
    else out.set(rawName, null);
    p = body + Math.ceil(size / 512) * 512;
  }
}

/** Verified ROM bytes from the archive. Returns Map(name -> Buffer) of exactly the policy's files, or throws. */
function extractRoms(archive, policy) {
  validatePolicy(policy);
  const t = policy.tarball;
  if (!Buffer.isBuffer(archive) && !(archive instanceof Uint8Array)) throw new Error('ROM archive must be bytes');
  const arc = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
  if (arc.length === 0 || arc.length > t.maxBytes) throw new Error(`ROM archive size ${arc.length} is outside 1..${t.maxBytes}`);
  if (sha256(arc) !== t.sha256) throw new Error('ROM archive SHA-256 does not match the pinned value');
  let tar;
  try { tar = zlib.gunzipSync(arc, { maxOutputLength: t.expandedMaxBytes }); } catch (e) {
    throw new Error(`ROM archive could not be unpacked within ${t.expandedMaxBytes} bytes: ${e.code || e.message}`);
  }
  const wanted = new Set(Object.keys(policy.files));
  const found = readFlatTar(tar, wanted, t.expandedMaxBytes);
  const files = new Map();
  for (const [name, f] of Object.entries(policy.files)) {
    const b = found.get(name);
    if (!b) throw new Error(`${name} is missing from the ROM archive`);
    if (b.length !== f.size) throw new Error(`${name}: size ${b.length} differs from the pinned ${f.size}`);
    if (sha256(b) !== f.sha256) throw new Error(`${name}: SHA-256 does not match the pinned value`);
    validateElf(b, f.machine);
    files.set(name, b);
  }
  return files;
}

const plainDir = (dir, io) => { const st = io.lstatSync(dir); if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('ROM folder is not a plain directory'); };

/** Writes all of `data`, looping over short writes. A write that makes no progress is an error, never a silent truncation. */
function writeAll(io, fd, data) {
  const b = typeof data === 'string' ? Buffer.from(data) : data;
  let off = 0;
  while (off < b.length) {
    const n = io.writeSync(fd, b, off, b.length - off);
    if (!Number.isInteger(n) || n <= 0) throw new Error('ROM install write made no progress');
    off += n;
  }
}

/** Atomic install of verified files into `dir`. Only policy names are written; the old install stays until the new one is in place. */
function installRoms(dir, files, policy, io = fs) {
  validatePolicy(policy);
  const names = Object.keys(policy.files);
  for (const n of names) if (!files.has(n)) throw new Error(`cannot install: ${n} is missing`);
  for (const [n, b] of files) if (!policy.files[n] || sha256(b) !== policy.files[n].sha256) throw new Error(`cannot install: ${n} is not a pinned ROM`);
  const parent = path.dirname(dir);
  io.mkdirSync(parent, { recursive: true });
  plainDir(parent, io);
  try { const st = io.lstatSync(dir); if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('ROM folder exists and is not a plain directory'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const tag = crypto.randomBytes(6).toString('hex');
  const tmp = `${dir}.tmp-${tag}`, old = `${dir}.old-${tag}`;
  io.mkdirSync(tmp, { mode: 0o700 });
  try {
    for (const n of names) {
      const fd = io.openSync(path.join(tmp, n), 'wx', 0o600);
      try { writeAll(io, fd, files.get(n)); io.fsyncSync(fd); } finally { io.closeSync(fd); }
    }
    const meta = { release: policy.release, license: policy.license, files: Object.fromEntries(names.map((n) => [n, policy.files[n].sha256])) };
    const fd = io.openSync(path.join(tmp, 'roms.json'), 'wx', 0o600);
    try { writeAll(io, fd, JSON.stringify(meta)); io.fsyncSync(fd); } finally { io.closeSync(fd); }
    // Verify what was staged (size, SHA-256, ELF) from disk BEFORE the old install is touched.
    for (const n of names) loadRom(tmp, n, policy, io);
    let hadOld = false;
    try { io.renameSync(dir, old); hadOld = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    try { io.renameSync(tmp, dir); } catch (e) { if (hadOld) { try { io.renameSync(old, dir); } catch { /* keep going: report the first error */ } } throw e; }
    if (hadOld) io.rmSync(old, { recursive: true, force: true });
  } catch (e) {
    io.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}

/** Reads one cached ROM. The hash is checked against the policy, never against anything stored next to the file. */
function loadRom(dir, name, policy, io = fs) {
  validatePolicy(policy);
  const f = policy.files[name];
  if (!f) throw new Error('not an allow-listed ROM name');
  plainDir(dir, io);
  const p = path.join(dir, name);
  const pre = io.lstatSync(p);
  if (pre.isSymbolicLink() || !pre.isFile()) throw new Error('ROM is not a regular file');
  const c = io.constants;
  const fd = io.openSync(p, c.O_RDONLY | (c.O_NOFOLLOW || 0) | (c.O_NONBLOCK || 0));
  try {
    const st = io.fstatSync(fd);
    if (!st.isFile()) throw new Error('ROM is not a regular file');
    if (st.size !== f.size) throw new Error('ROM size differs from the pinned size');
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) { const n = io.readSync(fd, buf, off, st.size - off, off); if (n === 0) break; off += n; }
    if (off !== st.size) throw new Error('short read');
    if (sha256(buf) !== f.sha256) throw new Error('ROM SHA-256 does not match the pinned value');
    validateElf(buf, f.machine);
    return buf;
  } finally { io.closeSync(fd); }
}

/** A ROM the user selected at run time: accepted only when byte-identical to the pinned ROM for `chip`. */
function verifyUserRom(bytes, chip, policy) {
  validatePolicy(policy);
  const entry = Object.entries(policy.files).find(([, f]) => f.chip === chip);
  if (!entry) throw new Error('no pinned ROM for this chip');
  if (!(bytes instanceof Uint8Array)) throw new Error('ROM must be bytes');
  if (bytes.length !== entry[1].size) throw new Error('ROM size differs from the pinned ROM for this chip');
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (sha256(buf) !== entry[1].sha256) throw new Error('ROM is not the pinned ROM for this chip (SHA-256 differs)');
  validateElf(buf, entry[1].machine);
  return buf;
}

/** Real transport: https only, allow-listed hosts, bounded redirects, byte cap, an inactivity timeout AND a wall-clock deadline for
 *  the whole download (all redirects included). Unused redirect/error bodies are destroyed, never drained, and the promise settles
 *  exactly once, including when the connection is aborted or closed early. `https` is the seam tests replace. */
function httpsGet(url, { maxBytes, hosts, timeoutMs = 60000, totalMs = 120000, maxRedirects = 4 }, https = require('node:https')) {
  return new Promise((resolve, reject) => {
    let done = false, curReq = null, curRes = null;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      try { if (curRes) curRes.destroy(); } catch { /* already gone */ }
      try { if (curReq) curReq.destroy(); } catch { /* already gone */ }
      if (err) reject(err); else resolve(val);
    };
    const deadline = setTimeout(() => finish(new Error('ROM download exceeded the total time limit')), totalMs);
    if (deadline.unref) deadline.unref();
    const step = (u, left) => {
      let parsed;
      try { parsed = new URL(u); } catch { finish(new Error('bad ROM download URL')); return; }
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !hosts.includes(parsed.hostname)) { finish(new Error('ROM download host is not allowed')); return; }
      const req = https.get(parsed, { timeout: timeoutMs }, (res) => {
        if (done) { res.destroy(); return; }
        curRes = res;
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.destroy(); // the redirect body is never read
          if (left <= 0) { finish(new Error('too many redirects')); return; }
          let next;
          try { next = new URL(res.headers.location, parsed).href; } catch { finish(new Error('bad redirect')); return; }
          step(next, left - 1);
          return;
        }
        if (code !== 200) { finish(new Error(`ROM download failed: HTTP ${code}`)); return; }
        const len = Number(res.headers['content-length']);
        if (Number.isFinite(len) && len > maxBytes) { finish(new Error('ROM download is larger than allowed')); return; }
        const chunks = []; let n = 0, ended = false;
        res.on('data', (c) => { n += c.length; if (n > maxBytes) finish(new Error('ROM download is larger than allowed')); else chunks.push(c); });
        res.on('end', () => { ended = true; finish(null, Buffer.concat(chunks)); });
        res.on('aborted', () => finish(new Error('ROM download was cut off')));
        res.on('close', () => { if (!ended) finish(new Error('ROM download was cut off')); });
        res.on('error', (e) => finish(e));
      });
      curReq = req;
      req.on('timeout', () => finish(new Error('ROM download timed out')));
      req.on('error', (e) => finish(e));
    };
    step(url, maxRedirects);
  });
}

const archiveUrl = (policy) => `https://github.com/espressif/esp-rom-elfs/releases/download/${policy.release}/esp-rom-elfs-${policy.release}.tar.gz`;

/** Downloads the pinned archive and returns its bytes (hash checked later by extractRoms, before anything is parsed). */
async function downloadArchive(policy, get = httpsGet) {
  validatePolicy(policy);
  const buf = await get(archiveUrl(policy), { maxBytes: policy.tarball.maxBytes, hosts: policy.hosts });
  if (!Buffer.isBuffer(buf)) throw new Error('ROM download returned no bytes');
  if (buf.length > policy.tarball.maxBytes) throw new Error('ROM download is larger than allowed');
  return buf;
}

module.exports = { validatePolicy, validateElf, extractRoms, installRoms, loadRom, verifyUserRom, downloadArchive, httpsGet, archiveUrl, EM_XTENSA };
