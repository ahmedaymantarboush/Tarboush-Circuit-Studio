// Pure, testable pieces of the Xtensa toolchain fetch (docs/notes/xtensa-toolchain-fetch.md): the pin and its host
// allowlist, the byte check, the bounded tar reader and the cache location. No network here, so every refusal is
// testable with a fixture instead of trusted as a comment.
//
// The reader is tuned against the real archive, not against imagination: the pinned toolchain has 5,415 members, of which
// 383 directories (written "d/"), 54 symlinks, 31 hardlinks and 485 GNU long-name headers. A rule that refuses any of
// those is not fail-closed, it is a toolchain that cannot be fetched.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const HEX64 = /^[0-9a-f]{64}$/;
const PIN_FIELDS = ['name', 'version', 'url', 'sha256', 'licence', 'fetched'];

/** The only hosts a toolchain fetch may touch: the Espressif release host and the hosts GitHub redirects assets to. */
export const ALLOWED_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'dl.espressif.com'];
export const MAX_REDIRECT_HOPS = 3;
/** A stalled stream must fail the fetch rather than hang the build; the whole fetch also has a deadline. */
export const FETCH_STALL_MS = 60_000;
/** 15 minutes for a 170 MB asset: generous for a slow link, finite so a hung server cannot hang the build. */
export const FETCH_TIMEOUT_MS = 15 * 60 * 1000;
/** Compressed bytes a single fetch may pull, and the wall clock it may take. */
export const MAX_COMPRESSED_BYTES = 512 * 1024 * 1024;
/**
 * Expanded bytes a single fetch may produce. Measured, not guessed: the pinned toolchain is 169,923,417 bytes compressed
 * and 581,447,680 bytes expanded (3.4:1), so a 512 MiB cap refused the real archive.
 */
export const MAX_EXPANDED_BYTES = 2 * 1024 * 1024 * 1024;
/** A bomb is caught by the ratio, a legitimate giant by the absolute cap; neither is relied on alone. */
export const MAX_EXPANSION_RATIO = 10;
/** The ratio is only checked once this much output exists, so a legitimately compressible start cannot trip it. */
export const RATIO_CHECK_MIN_BYTES = 64 * 1024 * 1024;
/** GNU long names and pax records are capped: the longest name in the real archive is 142 characters. */
export const MAX_LONG_NAME_BYTES = 4096;
export const MAX_PAX_RECORD_BYTES = 64 * 1024;
/** A million tiny members would exhaust inodes even inside the byte caps; the real archive has 5,415. */
export const MAX_MEMBERS = 50_000;

/** The pin must be complete before anything is fetched: a value nobody recorded is worse than no value. */
export function validatePin(pin, allowedHosts = ALLOWED_HOSTS) {
  if (!pin || typeof pin !== 'object') throw new Error('xtensa pin: not an object');
  for (const field of PIN_FIELDS) {
    const v = pin[field];
    if (typeof v !== 'string' || !v.trim()) throw new Error(`xtensa pin: ${field} is missing or empty`);
  }
  if (!HEX64.test(pin.sha256)) throw new Error(`xtensa pin: sha256 must be 64 lowercase hex characters, got "${pin.sha256}"`);
  // The byte count is not decoration: it is the second value the publisher's checksum line has to agree with, so a pin
  // without one would make that comparison skippable. Required, and a positive integer (the type, not a numeric string).
  if (!Number.isInteger(pin.bytes) || pin.bytes <= 0) throw new Error(`xtensa pin: bytes must be a positive integer, got ${JSON.stringify(pin.bytes)}`);
  let url;
  try { url = new URL(pin.url); } catch { throw new Error(`xtensa pin: url is not a URL: "${pin.url}"`); }
  if (url.protocol !== 'https:') throw new Error(`xtensa pin: url must be https, got ${url.protocol}`);
  if (!allowedHosts.includes(url.hostname)) {
    throw new Error(`xtensa pin: host "${url.hostname}" is not one of the allowlisted hosts (${allowedHosts.join(', ')})`);
  }
  return pin;
}

/** Every hop of a redirect chain must land on an allowlisted host, and the chain must be short. */
/**
 * Every hop - the first URL and each redirect - must be https on the default port, carry no credentials, and point at an
 * allowlisted host. The sha pin means a tampered body is refused anyway; this is about the ruling that the fetch is
 * https-only against the official hosts, and about not sending the request in clear text.
 */
export function checkUrlAllowed(rawUrl, allowedHosts = ALLOWED_HOSTS) {
  let url;
  try { url = new URL(String(rawUrl)); } catch { throw new Error(`xtensa fetch: "${rawUrl}" is not a URL`); }
  if (url.protocol !== 'https:') throw new Error(`xtensa fetch: "${rawUrl}" is not https (${url.protocol}); refusing to fetch in clear`);
  if (url.port !== '' && url.port !== '443') throw new Error(`xtensa fetch: "${rawUrl}" uses port ${url.port}; only the default 443 is allowed`);
  if (url.username || url.password) throw new Error(`xtensa fetch: "${rawUrl}" carries credentials in the URL; refusing`);
  if (!allowedHosts.includes(url.hostname)) throw new Error(`xtensa fetch: host "${url.hostname}" is not allowlisted (${allowedHosts.join(', ')})`);
  return url;
}

export function checkRedirect(fromHost, toHost, hops, allowedHosts = ALLOWED_HOSTS) {
  if (!allowedHosts.includes(toHost)) throw new Error(`xtensa fetch: redirect from "${fromHost}" to a host that is not allowlisted ("${toHost}")`);
  if (!Number.isInteger(hops) || hops < 1) throw new Error(`xtensa fetch: bad redirect hop count ${hops}`);
  if (hops > MAX_REDIRECT_HOPS) throw new Error(`xtensa fetch: redirect chain of ${hops} hops is over the ${MAX_REDIRECT_HOPS}-hop cap`);
  return toHost;
}

/** The bytes are checked against the pin, never against a hash that came down with them. */
export function checkSha256(bytes, expected) {
  if (!HEX64.test(String(expected))) throw new Error(`xtensa: the expected sha256 is not 64 hex characters: "${expected}"`);
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== expected) throw new Error(`xtensa: the downloaded bytes hash to ${got} but the pin says ${expected}; nothing was extracted`);
  return true;
}

/** Decompression bounds, enforced while streaming: the absolute cap from byte 0, the ratio once enough output exists. */
export function checkExpansion(compressedBytes, expandedBytes, opts = {}) {
  const cap = opts.maxExpandedBytes ?? MAX_EXPANDED_BYTES;
  const ratioMin = opts.ratioMinBytes ?? RATIO_CHECK_MIN_BYTES;
  const ratio = opts.maxRatio ?? MAX_EXPANSION_RATIO;
  if (expandedBytes > cap) {
    throw new Error(`xtensa gunzip: ${expandedBytes} bytes expanded is over the ${cap}-byte cap`);
  }
  if (expandedBytes >= ratioMin && compressedBytes > 0 && expandedBytes / compressedBytes > ratio) {
    throw new Error(`xtensa gunzip: expansion ratio ${(expandedBytes / compressedBytes).toFixed(1)}:1 is over the ${ratio}:1 ceiling`);
  }
  return expandedBytes;
}

const field = (header, off, len) => header.toString('ascii', off, off + len).split('\0')[0].trim();
// Names are read without trimming, in latin1 so a high byte is seen as non-ASCII instead of being masked into a letter.
const nameField = (header, off, len) => header.toString('latin1', off, off + len).split('\0')[0];
const OCTAL = /^[0-7]*$/;
const ALLOWED_TYPES = new Set(['0', '\0', '5', '2', '1']);
const REFUSED_TYPE_NAMES = { '3': 'character device', '4': 'block device', '6': 'fifo', g: 'pax global header' };

/** Modes are normalised, never taken from the archive: no setuid/setgid/sticky, no group or world write. */
function safeMode(raw) {
  const n = parseInt(raw, 8);
  const bits = Number.isFinite(n) ? n : 0o644;
  return ((bits & 0o100) ? 0o755 : 0o644).toString(8).padStart(4, '0');
}

/** A member name must already be normalised: no '.', no empty segments, no trailing slash. Anything else is refused. */
function normaliseName(name) {
  return name.split('/').filter((seg) => seg !== '' && seg !== '.').join('/');
}

// Linux only (docs/notes: "Linux x86_64 build host only"), so the Windows-name family is not refused: real GCC headers
// include names like bits/basic_file. and real C trees include include/aux.h. A trailing space is still refused, and
// costs nothing: the real archive has none.
function checkName(name) {
  if (name.includes('\0')) throw new Error('xtensa tar: member name contains a NUL');
  if (/[^\x20-\x7e]/.test(name)) throw new Error(`xtensa tar: member name "${name}" is not ASCII, and toolchain names always are`);
  if (name.includes('\\')) throw new Error(`xtensa tar: member name "${name}" contains a backslash`);
  if (/^[A-Za-z]:/.test(name)) throw new Error(`xtensa tar: member name "${name}" is a Windows drive path`);
  if (name.startsWith('/') || path.posix.isAbsolute(name)) throw new Error(`xtensa tar: absolute member path "${name}"`);
  if (name.split('/').includes('..')) throw new Error(`xtensa tar: member path "${name}" climbs out with ..`);
  for (const seg of name.split('/')) {
    if (seg !== '.' && seg !== '..' && seg.endsWith(' ')) throw new Error(`xtensa tar: member name "${name}" has a trailing space`);
  }
}

/** pax records: "len key=value\n". Only path and linkpath are accepted; any other key is ignored, never trusted. */
function parsePax(data) {
  if (data.length > MAX_PAX_RECORD_BYTES) throw new Error(`xtensa tar: pax header of ${data.length} bytes is over the ${MAX_PAX_RECORD_BYTES}-byte cap`);
  const out = {};
  let at = 0;
  const text = Buffer.from(data).toString('utf8');
  while (at < text.length) {
    if (text[at] === '\n') { at += 1; continue; }
    const space = text.indexOf(' ', at);
    if (space < 0) throw new Error('xtensa tar: pax record has no length field');
    const len = parseInt(text.slice(at, space), 10);
    if (!Number.isFinite(len) || len <= 0 || at + len > text.length) throw new Error('xtensa tar: pax record length is not usable');
    const record = text.slice(space + 1, at + len).replace(/\n$/, '');
    const eq = record.indexOf('=');
    if (eq < 0) throw new Error('xtensa tar: pax record has no key=value');
    const key = record.slice(0, eq);
    if (key === 'path') out.path = record.slice(eq + 1);
    else if (key === 'linkpath') out.linkpath = record.slice(eq + 1);
    at += len;
  }
  return out;
}

/**
 * The lexical half of the symlink rule, shared by the reader and the extractor: an empty target, a backslash, a drive
 * letter, a self-loop, an absolute target, ".." after a named segment, or a target that resolves outside the root are
 * all refused. ".." is allowed only as a LEADING run: after a named segment the lexical answer is not the answer on
 * disk, because that segment may itself be a symlink ("d/l/.." is not "d"). Returns the resolved relative path; the
 * reader adds the symlink-state checks on top, and the extractor adds its on-disk parent walk.
 */
export function checkSymlinkTarget(name, target) {
  if (target === '') throw new Error(`xtensa tar: symlink "${name}" has an empty target`);
  if (target.includes('\\')) throw new Error(`xtensa tar: symlink "${name}" -> "${target}" contains a backslash`);
  if (/^[A-Za-z]:/.test(target)) throw new Error(`xtensa tar: symlink "${name}" -> "${target}" is a drive-relative target`);
  if (target === name) throw new Error(`xtensa tar: symlink "${name}" points at itself`);
  if (path.posix.isAbsolute(target)) throw new Error(`xtensa tar: symlink "${name}" -> "${target}" is absolute`);
  const segs = target.split('/');
  const firstNamed = segs.findIndex((seg) => seg !== '..');
  if (firstNamed !== -1 && segs.slice(firstNamed).includes('..')) {
    throw new Error(`xtensa tar: symlink "${name}" -> "${target}" uses ".." after a named segment; only a leading run of ".." is allowed`);
  }
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(name), target));
  if (resolved === '..' || resolved.startsWith('../') || path.posix.isAbsolute(resolved)) {
    throw new Error(`xtensa tar: symlink "${name}" -> "${target}" resolves outside the archive ("${resolved}")`);
  }
  return resolved;
}

/**
 * Read a ustar archive with limits. Supports what real toolchains contain - GNU long names (L/K), pax path and linkpath
 * (x), directory members written "d/", hardlinks and safe ".." symlinks - and refuses what would escape the root or
 * defeat the checks: absolute paths, climbing names, non-ASCII, escaping symlinks, chained symlinks, duplicates,
 * corrupt headers, truncated members, devices, fifos, pax global headers and an expanded size over the cap.
 */
export function readTarBounded(bytes, opts = {}) {
  const maxExpandedBytes = opts.maxExpandedBytes ?? MAX_EXPANDED_BYTES;
  const maxMembers = opts.maxMembers ?? MAX_MEMBERS;
  const entries = [];
  const seenLower = new Set();
  const kinds = new Map();
  const symlinkPaths = new Set();
  const resolvedLinks = [];
  let pendingName = null;
  let pendingLink = null;
  const pendingSeen = new Set();
  const byExactPath = new Map();
  let expanded = 0;
  let off = 0;

  const takePending = () => {
    const name = pendingName; const link = pendingLink;
    pendingName = null; pendingLink = null;
    pendingSeen.clear();
    return { name, link };
  };

  while (off + 512 <= bytes.length) {
    const header = bytes.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const stated = field(header, 148, 8);
    if (!OCTAL.test(stated)) throw new Error(`xtensa tar: header checksum "${stated}" is not octal`);
    const copy = Buffer.from(header);
    copy.write('        ', 148, 'ascii');
    const actual = copy.reduce((a, b) => a + b, 0);
    if (parseInt(stated, 8) !== actual) throw new Error(`xtensa tar: header checksum ${stated} does not match the header (${actual.toString(8)})`);
    const type = header.toString('ascii', 156, 157);
    const rawName = nameField(header, 0, 100);
    const link = nameField(header, 157, 100);
    const prefix = nameField(header, 345, 155);
    let name = prefix ? `${prefix}/${rawName}` : rawName;
    const size = parseInt(field(header, 124, 12) || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error(`xtensa tar: member "${name}" has an unreadable size`);
    off += 512;
    if (off + size > bytes.length) throw new Error(`xtensa tar: member "${name}" is truncated (${bytes.length - off} bytes of ${size})`);
    const data = bytes.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    expanded += size;
    if (expanded > maxExpandedBytes) throw new Error(`xtensa tar: expanded size ${expanded} is over the cap ${maxExpandedBytes}`);

    if (type === 'g') throw new Error(`xtensa tar: member type "g" (pax global header) is refused`);
    if (type === 'L' || type === 'K' || type === 'x') {
      // A real GNU tar writes an L for a long name and a K for its long link target before the same member, so one of
      // each type is allowed; a repeat of the same type would silently replace the first and is refused.
      if (pendingSeen.has(type)) throw new Error(`xtensa tar: extended header "${type}" follows another of the same type; a member takes at most one L, one K and one x`);
      pendingSeen.add(type);
      if (type === 'L' || type === 'K') {
        if (size > MAX_LONG_NAME_BYTES) throw new Error(`xtensa tar: long name of ${size} bytes is over the ${MAX_LONG_NAME_BYTES}-byte cap`);
        const long = Buffer.from(data).toString('latin1').replace(/\0+$/, '');
        if (type === 'L') pendingName = long; else pendingLink = long;
      } else {
        const rec = parsePax(data);
        if (rec.path !== undefined) pendingName = rec.path;
        if (rec.linkpath !== undefined) pendingLink = rec.linkpath;
      }
      continue;
    }
    if (REFUSED_TYPE_NAMES[type]) throw new Error(`xtensa tar: member type "${type}" (${REFUSED_TYPE_NAMES[type]}) is refused`);
    if (!ALLOWED_TYPES.has(type)) throw new Error(`xtensa tar: unknown member type "${type}"`);

    const pending = takePending();
    if (pending.name) name = pending.name;
    const memberLink = pending.link ?? link;
    // GNU tar and bsdtar write every directory as "d/". Exactly one trailing slash is stripped for a directory member
    // only; files and symlinks still refuse it, and every check runs on the stripped form.
    if (type === '5' && name.endsWith('/')) name = name.slice(0, -1);
    if (type !== '5' && name.endsWith('/')) throw new Error(`xtensa tar: only a directory member may end with a slash ("${name}")`);

    checkName(name);
    const normalised = normaliseName(name);
    if (normalised !== name) throw new Error(`xtensa tar: member "${name}" is not a normalised path (would be "${normalised}")`);
    const lower = name.toLowerCase();
    if (seenLower.has(lower)) throw new Error(`xtensa tar: duplicate member "${name}"`);
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/').toLowerCase();
      if (symlinkPaths.has(parent)) throw new Error(`xtensa tar: member "${name}" passes through the symlink "${parent}"`);
      if (kinds.get(parent) === 'file') throw new Error(`xtensa tar: member "${name}" sits below the file member "${parent}"`);
    }

    if (type === '2') {
      // The lexical half of the symlink rule is shared with the extractor, so both enforce the same thing.
      const resolved = checkSymlinkTarget(name, memberLink);
      const resolvedLower = resolved.toLowerCase();
      const resParts = resolvedLower.split('/');
      for (let i = 1; i <= resParts.length; i++) {
        const walked = resParts.slice(0, i).join('/');
        if (symlinkPaths.has(walked)) throw new Error(`xtensa tar: symlink "${name}" -> "${memberLink}" passes through the symlink "${walked}"`);
      }
      for (const earlier of seenLower) {
        if (earlier.startsWith(`${lower}/`)) throw new Error(`xtensa tar: symlink "${name}" would capture the earlier member "${earlier}"`);
      }
      for (const earlier of resolvedLinks) {
        if (earlier.resolved.startsWith(`${lower}/`)) {
          throw new Error(`xtensa tar: symlink "${name}" would capture the earlier link target "${earlier.resolved}"`);
        }
      }
      symlinkPaths.add(lower);
      resolvedLinks.push({ name: lower, resolved: resolvedLower });
    }
    if (type === '1') {
      // Hardlinks are real in the pinned archive (31 of them, libc.a -> libg.a). The extractor materialises one as a
      // copy of its target's bytes and never creates a link, so no link syscall runs on archive content.
      if (memberLink === '') throw new Error(`xtensa tar: hardlink "${name}" has no target`);
      // The target must be the EXACT path of an earlier member, not a normalised or case-folded version of it: a
      // normalised match accepts "./f", "F" and "/f" as if they were "f", and the extractor would then copy from a path
      // that does not exist. Chains are allowed and resolve to the final regular file's bytes.
      const target = byExactPath.get(memberLink);
      if (!target || (target.type !== '0' && target.type !== '1')) {
        throw new Error(`xtensa tar: hardlink "${name}" -> "${memberLink}" is not an earlier regular file`);
      }
    }

    seenLower.add(lower);
    kinds.set(lower, type === '5' ? 'dir' : type === '2' ? 'symlink' : 'file');
    const entry = { path: name, type, link: memberLink, size, mode: safeMode(field(header, 100, 8)), data, copyFrom: undefined, copyBytes: size };
    if (type === '1') {
      const source = byExactPath.get(memberLink);
      entry.copyFrom = source.type === '0' ? memberLink : source.copyFrom;
      // A hardlink's own header size is 0, so without this the bytes it will copy are free: one 500 MB file and 10,000
      // hardlinks would write 5 TB under a 2 GiB cap. The target's size counts toward the same total.
      entry.copyBytes = source.type === '0' ? source.size : source.copyBytes;
      expanded += entry.copyBytes;
      if (expanded > maxExpandedBytes) {
        throw new Error(`xtensa tar: expanded size ${expanded} is over the cap ${maxExpandedBytes} (hardlink "${name}" copies ${entry.copyBytes} bytes)`);
      }
    }
    entries.push(entry);
    if (entries.length > maxMembers) throw new Error(`xtensa tar: more than ${maxMembers} members; refusing an archive that would exhaust inodes`);
    byExactPath.set(name, entry);
  }
  if (pendingName || pendingLink) throw new Error('xtensa tar: extended header at the end of the archive applies to no member');
  return entries;
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/** The toolchain cache must live outside the repo and must not be an ancestor of it: resolved, not compared as text. */
/**
 * Resolve a path through the deepest ancestor that exists: realpath() the existing part, then re-append the missing
 * tail. plain path.resolve() does not follow a symlink in the existing part, so a not-yet-created cache under a
 * symlinked directory was compared as text and passed a check that the real path would have failed.
 */
export function resolveThroughExisting(p) {
  let cur = path.resolve(p);
  const tail = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...tail.slice().reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return path.join(cur, ...tail.slice().reverse());
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

export function cacheRoot(cacheDir, repoRoot) {
  const cache = resolveThroughExisting(cacheDir);
  const repo = resolveThroughExisting(repoRoot);
  const rel = path.relative(repo, cache);
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  const ancestor = path.relative(cache, repo);
  const isAncestor = ancestor === '' || (!ancestor.startsWith('..') && !path.isAbsolute(ancestor));
  if (inside) throw new Error(`xtensa cache: ${cacheDir} resolves inside the repo (${repo}); the cache must live outside the repo`);
  if (isAncestor) throw new Error(`xtensa cache: ${cacheDir} is an ancestor of the repo (${repo}); the cache must live outside the repo`);
  // The resolved path is returned on purpose: the caller must write to the path the checks were made on, not through
  // the unresolved name it was handed.
  return cache;
}

/** A gzip header is small: the fixed 10 bytes plus optional fields. Anything longer is not a toolchain tarball. */
export const MAX_GZIP_HEADER_BYTES = 4096;

/** Parse the gzip member header and return where the deflate data starts. Reserved flags are refused, not ignored. */
export function parseGzipHeader(head) {
  if (head.length < 10) throw new Error('xtensa gunzip: the file is too short to be gzip');
  if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error('xtensa gunzip: the file is not gzip (bad magic)');
  if (head[2] !== 8) throw new Error(`xtensa gunzip: compression method ${head[2]} is not deflate`);
  const flags = head[3];
  if (flags & 0xe0) throw new Error(`xtensa gunzip: header flags 0x${flags.toString(16)} use reserved bits`);
  let at = 10;
  if (flags & 0x04) {
    if (at + 2 > head.length) throw new Error('xtensa gunzip: header extra field runs past the header cap');
    const xlen = head.readUInt16LE(at);
    at += 2 + xlen;
  }
  for (const bit of [0x08, 0x10]) {
    if (flags & bit) {
      const nul = head.indexOf(0, at);
      if (nul < 0) throw new Error('xtensa gunzip: header name or comment runs past the header cap');
      at = nul + 1;
    }
  }
  if (flags & 0x02) at += 2;
  if (at > head.length || at > MAX_GZIP_HEADER_BYTES) throw new Error(`xtensa gunzip: gzip header of ${at} bytes is over the ${MAX_GZIP_HEADER_BYTES}-byte cap`);
  return at;
}

/**
 * Decompress exactly one gzip member into a fresh temp file in the cache directory and return its path.
 *
 * Why not zlib's gunzip alone: it decompresses concatenated members silently and ignores trailing bytes, so "one
 * archive, nothing after it" cannot be checked from its output. Here the member framing is checked instead - the
 * deflate stream must consume exactly the bytes between the header and the 8-byte footer, the footer's CRC32 and ISIZE
 * must match what came out, and anything else is refused. The output never sits in memory: it streams to a file opened
 * exclusively with mode 0600, and every failure path unlinks it.
 */
export async function gunzipToTempFile(compressedPath, opts = {}) {
  const cacheDir = opts.cacheDir;
  if (!cacheDir) throw new Error('xtensa gunzip: no cache directory given');
  // cacheDir is NOT validated here: callers must run cacheRoot() first, which refuses a cache inside or above the repo.
  // The temp file is created in whatever directory it is handed, so that check is the caller's, and the extractor test
  // asserts it is made.
  const maxExpandedBytes = opts.maxExpandedBytes ?? MAX_EXPANDED_BYTES;
  const ratioMinBytes = opts.ratioMinBytes ?? RATIO_CHECK_MIN_BYTES;
  const maxRatio = opts.maxRatio ?? MAX_EXPANSION_RATIO;
  const size = fs.statSync(compressedPath).size;
  const headLen = Math.min(size, MAX_GZIP_HEADER_BYTES);
  const head = Buffer.alloc(headLen);
  const fdIn = fs.openSync(compressedPath, 'r');
  let headerLen;
  const footer = Buffer.alloc(8);
  try {
    fs.readSync(fdIn, head, 0, headLen, 0);
    headerLen = parseGzipHeader(head);
    if (size < headerLen + 8 + 1) throw new Error('xtensa gunzip: the file ends before any deflate data');
    fs.readSync(fdIn, footer, 0, 8, size - 8);
  } finally {
    fs.closeSync(fdIn);
  }

  const tempPath = path.join(cacheDir, `.xtensa-gunzip-${process.pid}-${randomBytes(8).toString('hex')}.tar`);
  const fdOut = fs.openSync(tempPath, 'wx', 0o600);
  const inflate = zlib.createInflateRaw();
  let expanded = 0;
  let crc = 0;
  let opened = true;
  const sink = new Writable({
    write(chunk, _enc, done) {
      try {
        expanded += chunk.length;
        // The cap is checked per chunk, so it can overshoot by at most one chunk (1 MiB) - fine at 2 GiB. The ratio's
        // denominator is the whole compressed file size, which is the right one: a bomb's whole input is its whole cost.
        checkExpansion(Math.max(size, 1), expanded, { maxExpandedBytes, ratioMinBytes, maxRatio });
        crc = zlib.crc32(chunk, crc);
        fs.writeSync(fdOut, chunk);
        done();
      } catch (e) { done(e); }
    },
  });
  const source = fs.createReadStream(compressedPath, { start: headerLen, end: size - 9, highWaterMark: 1024 * 1024 });
  try {
    await pipeline(source, inflate, sink);
    // inflate.bytesWritten counts the bytes the engine CONSUMED, not the bytes offered: verified on Node v22.23.5 by
    // feeding raw deflate plus 8 junk bytes (35 consumed of 43 offered). If that ever changes to "offered", the check
    // below silently passes trailing bytes, which is why two tests exist for it rather than this comment alone.
    const consumed = headerLen + inflate.bytesWritten;
    if (consumed !== size - 8) {
      throw new Error(`xtensa gunzip: the deflate stream ends at byte ${consumed} but the file is ${size} bytes: bytes after the gzip stream, or a second member, are refused`);
    }
    const wantCrc = footer.readUInt32LE(0);
    const wantSize = footer.readUInt32LE(4);
    if ((crc >>> 0) !== wantCrc) throw new Error(`xtensa gunzip: CRC32 mismatch (footer says ${wantCrc.toString(16)}, the bytes give ${(crc >>> 0).toString(16)}); the archive is corrupt`);
    if ((expanded % 2 ** 32) !== wantSize) throw new Error(`xtensa gunzip: footer size ${wantSize} does not match the ${expanded} bytes produced; the archive is corrupt`);
    fs.closeSync(fdOut); opened = false;
    return { path: tempPath, expandedBytes: expanded };
  } catch (e) {
    if (opened) { try { fs.closeSync(fdOut); } catch { /* already closed */ } }
    try { fs.unlinkSync(tempPath); } catch { /* never created */ }
    throw e;
  }
}

/** Modes are recomputed here as well as in the reader: an entry is data, and the extractor never trusts its mode. */
const extractMode = (raw) => {
  const bits = parseInt(String(raw ?? ''), 8);
  return ((Number.isFinite(bits) && (bits & 0o100)) ? 0o755 : 0o644);
};

const safeRelative = (p) => {
  const parts = String(p).split('/');
  return parts.length > 0 && !parts.includes('..') && !parts.includes('') && !path.posix.isAbsolute(String(p));
};

/**
 * Write the reader's entries under destDir and return counts.
 *
 * Containment is enforced HERE, not assumed from the caller: entries are re-validated even though today's only caller
 * feeds readTarBounded output, because a hand-built entry must not be able to create a symlink to /etc/passwd or copy a
 * file from outside the root.
 *
 * The tree is built in a fresh 0700 staging directory beside the destination, with the pin written into it last, and
 * only then renamed into place, so a failed run leaves no half-extracted directory for a consumer to trip over. A
 * rename onto a non-empty directory fails, so a partial leftover is refused rather than reused. The swap race needs
 * local write access to the cache by the same user, which is outside the hostile-archive threat model.
 */
export function extractTar(entries, destDir, opts = {}) {
  const repoRoot = opts.repoRoot ?? process.cwd();
  const pinSha256 = String(opts.pinSha256 ?? '');
  if (!HEX64.test(pinSha256)) throw new Error(`xtensa extract: the pin sha256 is not 64 lowercase hex characters: "${pinSha256}"`);
  const checked = cacheRoot(destDir, repoRoot);
  // The staging directory is created from the RESOLVED parent, and the destination is rebuilt from it, so the path that
  // was checked is the path that is written even if the caller handed in an unresolved name.
  fs.mkdirSync(path.dirname(checked), { recursive: true, mode: 0o700 });
  const parent = fs.realpathSync(path.dirname(checked));
  const finalPath = path.join(parent, path.basename(checked));
  const root = fs.mkdtempSync(path.join(parent, '.xtensa-extract-'));
  fs.chmodSync(root, 0o700);
  const counts = { files: 0, dirs: 0, symlinks: 0, hardlinks: 0 };
  const written = new Set();

  const lstatOrNull = (p) => { try { return fs.lstatSync(p); } catch { return null; } };
  const ensureParents = (rel) => {
    const parts = rel.split('/').slice(0, -1);
    let cur = root;
    for (const part of parts) {
      cur = path.join(cur, part);
      const st = lstatOrNull(cur);
      if (st) {
        if (st.isSymbolicLink()) throw new Error(`xtensa extract: "${cur}" is a symlink on disk; refusing to write through it`);
        if (!st.isDirectory()) throw new Error(`xtensa extract: "${cur}" is not a directory; refusing to write through it`);
      } else {
        fs.mkdirSync(cur, { mode: 0o755 });
      }
    }
  };
  const writeAll = (fd, data) => {
    let off = 0;
    while (off < data.length) off += fs.writeSync(fd, data, off, data.length - off);
  };

  try {
    for (const entry of entries) {
      if (!safeRelative(entry.path)) throw new Error(`xtensa extract: "${entry.path}" is not a safe relative path`);
      if (entry.path === '.xtensa-pin.sha256') {
        throw new Error(`xtensa extract: member "${entry.path}" would collide with the pin file written last; refusing the archive`);
      }
      ensureParents(entry.path);
      const target = path.join(root, entry.path);
      if (entry.type === '5') {
        const st = lstatOrNull(target);
        if (st) {
          if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`xtensa extract: "${entry.path}" exists and is not a directory`);
        } else {
          fs.mkdirSync(target, { mode: 0o755 });
        }
        written.add(entry.path);
        counts.dirs += 1;
        continue;
      }
      if (entry.type === '2') {
        // shared with the reader: absolute targets, a ".." after a named segment and targets that resolve outside are
        // all refused here too, so a hand-built entry cannot link out of the root
        checkSymlinkTarget(entry.path, entry.link);
        if (lstatOrNull(target)) throw new Error(`xtensa extract: "${entry.path}" exists; refusing to overwrite it with a symlink`);
        fs.symlinkSync(entry.link, target);
        written.add(entry.path);
        counts.symlinks += 1;
        continue;
      }
      if (entry.type === '1') {
        if (!entry.copyFrom) throw new Error(`xtensa extract: hardlink "${entry.path}" has no canonical source`);
        if (!safeRelative(entry.copyFrom)) throw new Error(`xtensa extract: hardlink "${entry.path}" copies from "${entry.copyFrom}", which is not a safe relative path`);
        if (!written.has(entry.copyFrom)) throw new Error(`xtensa extract: hardlink "${entry.path}" copies from "${entry.copyFrom}", which this run has not written`);
        ensureParents(entry.copyFrom);
        const src = path.join(root, entry.copyFrom);
        const realSrc = fs.realpathSync(src);
        if (realSrc !== root && !realSrc.startsWith(`${root}${path.sep}`)) {
          throw new Error(`xtensa extract: hardlink "${entry.path}" source "${entry.copyFrom}" resolves outside the root ("${realSrc}")`);
        }
        const fdIn = fs.openSync(src, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
        const fdOut = fs.openSync(target, 'wx', extractMode(entry.mode));
        try {
          const buf = Buffer.allocUnsafe(1 << 20);
          for (;;) {
            const n = fs.readSync(fdIn, buf, 0, buf.length, null);
            if (n === 0) break;
            writeAll(fdOut, buf.subarray(0, n));
          }
        } finally {
          fs.closeSync(fdIn); fs.closeSync(fdOut);
        }
        written.add(entry.path);
        counts.hardlinks += 1;
        continue;
      }
      if (entry.type === '0') {
        const fd = fs.openSync(target, 'wx', extractMode(entry.mode));
        try { writeAll(fd, entry.data ?? Buffer.alloc(0)); } finally { fs.closeSync(fd); }
        written.add(entry.path);
        counts.files += 1;
        continue;
      }
      throw new Error(`xtensa extract: member type "${entry.type}" has no extraction rule`);
    }
    // written last, so its presence means the tree is complete and from this pin
    const pinFd = fs.openSync(path.join(root, '.xtensa-pin.sha256'), 'wx', 0o644);
    try { writeAll(pinFd, Buffer.from(`${pinSha256}\n`, 'utf8')); } finally { fs.closeSync(pinFd); }
    fs.renameSync(root, finalPath);
    return counts;
  } catch (e) {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* already gone */ }
    throw e;
  }
}

/**
 * Download the pinned tarball into the cache directory and return where it landed.
 *
 * The order matters and is the point: the pin is validated, the cache is checked (outside the repo), the redirect chain
 * is walked by hand with every hop's host checked against the allowlist and the hop count capped, the body streams to an
 * exclusive 0600 file while a compressed-byte cap and a running sha256 are applied, and only bytes whose hash equals the
 * pin's survive. Nothing is decompressed here, so a mismatch never reaches gunzip or the reader.
 */
export async function fetchToolchain(pin, opts = {}) {
  const allowedHosts = opts.allowedHosts ?? ALLOWED_HOSTS;
  const validated = validatePin(pin, allowedHosts);
  const cacheDir = opts.cacheDir;
  if (!cacheDir) throw new Error('xtensa fetch: no cache directory given');
  const root = cacheRoot(cacheDir, opts.repoRoot ?? process.cwd());
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const maxCompressedBytes = opts.maxCompressedBytes ?? MAX_COMPRESSED_BYTES;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('xtensa fetch: no fetch implementation available');

  let url = checkUrlAllowed(validated.url, allowedHosts);
  let hops = 0;
  let res;
  for (;;) {
    res = await fetchImpl(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS) });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers?.get ? res.headers.get('location') : null;
      if (!location) throw new Error(`xtensa fetch: redirect ${res.status} from "${url}" carries no location`);
      const next = checkUrlAllowed(new URL(location, url).toString(), allowedHosts);
      hops += 1;
      checkRedirect(url.hostname, next.hostname, hops, allowedHosts);
      url = next;
      continue;
    }
    break;
  }
  if (res.status !== 200) throw new Error(`xtensa fetch: "${url}" answered ${res.status}; only a 200 is a download`);

  const tempPath = path.join(root, `.xtensa-download-${process.pid}-${randomBytes(8).toString('hex')}.tar.gz`);
  const fd = fs.openSync(tempPath, 'wx', 0o600);
  const hash = createHash('sha256');
  let bytes = 0;
  const stallMs = opts.stallMs ?? FETCH_STALL_MS;
  try {
    for await (const chunk of withStall(res.body, stallMs)) {
      const buf = Buffer.from(chunk);
      bytes += buf.length;
      if (bytes > maxCompressedBytes) throw new Error(`xtensa fetch: ${bytes} bytes is over the ${maxCompressedBytes}-byte compressed cap`);
      hash.update(buf);
      let off = 0;
      while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
    }
    fs.closeSync(fd);
  } catch (e) {
    try { fs.closeSync(fd); } catch { /* already closed */ }
    try { fs.unlinkSync(tempPath); } catch { /* never created */ }
    throw e;
  }
  const sha256 = hash.digest('hex');
  if (sha256 !== validated.sha256) {
    try { fs.unlinkSync(tempPath); } catch { /* already gone */ }
    throw new Error(`xtensa: the downloaded bytes hash to ${sha256} but the pin says ${validated.sha256}; nothing was extracted`);
  }
  return { path: tempPath, bytes, sha256, url: url.toString() };
}

/**
 * Espressif publishes ONE checksum file per release (`crosstool-NG-<tag>-checksum.sha256`), not one per asset: lines of
 * "<digest> *<filename>", with a "# <filename>: <bytes> bytes" comment above each. This reads OUR asset's line, and it
 * resolves nothing by position: the file must name our asset exactly once with a digest and exactly once with a size
 * comment, and a name carrying a path prefix is refused rather than matched by its basename. Security ran 19 hostile
 * files against the earlier version, which returned the first matching digest and let a missing size comment skip the
 * byte check silently; every one of those shapes is a refusal now.
 */
export function parseChecksumFile(text, assetName) {
  if (!assetName || /[\\/]/.test(assetName)) {
    throw new Error(`xtensa: "${assetName}" is not a plain file name; a checksum file names assets, not paths`);
  }
  const digests = [];
  const sizes = [];
  for (const line of String(text).split(/\r?\n/)) {
    const size = /^#\s*(.+?):\s*(\d+)\s+bytes\s*$/.exec(line);
    if (size) {
      const name = size[1].trim();
      if (name === assetName) sizes.push(Number(size[2]));
      else if (path.basename(name) === assetName) throw new Error(`xtensa: the publisher checksum file names "${name}" with a path prefix; "${assetName}" must be named exactly, never by its basename`);
      continue;
    }
    const digest = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!digest) continue;
    const name = digest[2].trim();
    if (name === assetName) digests.push(digest[1].toLowerCase());
    else if (path.basename(name) === assetName) throw new Error(`xtensa: the publisher checksum file names "${name}" with a path prefix; "${assetName}" must be named exactly, never by its basename`);
  }
  if (digests.length === 0) throw new Error(`xtensa: the publisher checksum file has no line for "${assetName}"`);
  if (digests.length > 1) throw new Error(`xtensa: the publisher checksum file names "${assetName}" ${digests.length} times; exactly one digest line is required and this file is ambiguous`);
  if (sizes.length === 0) throw new Error(`xtensa: the publisher checksum file carries no "# ${assetName}: N bytes" size comment; the byte check cannot be skipped, so a file without it is refused`);
  if (sizes.length > 1) throw new Error(`xtensa: the publisher checksum file carries ${sizes.length} size comments for "${assetName}"; exactly one size comment is required`);
  return { sha256: digests[0], bytes: sizes[0] };
}

/** A single-digest file ("<digest>  <filename>"), kept for a publisher that ships one per asset. */
export function parseSha256File(text) {
  const match = String(text).match(/\b([0-9a-fA-F]{64})\b/);
  if (!match) throw new Error('xtensa: the publisher .sha256 file contains no 64-hex digest');
  return match[1].toLowerCase();
}

/** A stalled stream must fail the fetch instead of hanging the build: no bytes for stallMs is a failure. */
async function* withStall(body, stallMs) {
  if (!body) return;
  const iterator = body[Symbol.asyncIterator]();
  for (;;) {
    let timer;
    const stall = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`xtensa fetch: no bytes for ${stallMs} ms; giving up on a stalled stream`)), stallMs);
    });
    let step;
    try {
      step = await Promise.race([iterator.next(), stall]);
    } finally {
      clearTimeout(timer);
    }
    if (step.done) return;
    yield step.value;
  }
}

/** A publisher checksum file is small; a huge one is not a checksum file. */
export const MAX_CHECKSUM_BYTES = 64 * 1024;

/** The pin against the publisher's release-wide checksum file, for our asset's own line (never the first line). */
export function checkPublisherChecksum(pin, checksumText) {
  const assetName = path.basename(new URL(pin.url).pathname);
  const { sha256, bytes } = parseChecksumFile(checksumText, assetName);
  if (sha256 !== String(pin.sha256).toLowerCase()) {
    throw new Error(`xtensa: the publisher checksum says ${sha256} for ${assetName} but the pin says ${pin.sha256}; refusing to use either`);
  }
  if (bytes !== pin.bytes) {
    throw new Error(`xtensa: the publisher says ${bytes} bytes for ${assetName} but the pin says ${pin.bytes}; refusing to use either`);
  }
  return { sha256, bytes };
}

/** Two independent values must agree: the pin we wrote and the digest the publisher publishes beside the bytes. */
export function checkPublisherSha256(pinSha256, publisherText) {
  const published = parseSha256File(publisherText);
  if (published !== String(pinSha256).toLowerCase()) {
    throw new Error(`xtensa: the publisher .sha256 says ${published} but the pin says ${pinSha256}; refusing to use either`);
  }
  return true;
}

/**
 * The whole chain, in the order that makes each refusal meaningful: fetch and verify the compressed bytes, cross-check
 * the publisher's own digest, decompress one member to a temp file, read the archive with its limits, extract it
 * atomically under a cache root outside the repo, and clean up both temp files on every path.
 */
async function publisherChecksumText(pin, opts) {
  if (opts.publisherChecksumText !== undefined) return opts.publisherChecksumText;
  if (!opts.checksumUrl) {
    throw new Error('xtensa install: no publisher checksum URL or text; refusing to install on the pin alone');
  }
  const { text } = await fetchText(opts.checksumUrl, {
    fetchImpl: opts.fetchImpl,
    allowedHosts: opts.allowedHosts,
    timeoutMs: opts.timeoutMs,
    maxBytes: MAX_CHECKSUM_BYTES,
  });
  return text;
}

export async function installToolchain(pin, opts = {}) {
  if (!opts.destDir) throw new Error('xtensa install: no destination directory given');
  const fetched = await fetchToolchain(pin, opts);
  let gz = null;
  try {
    // Required, not optional: two independent values must agree or nothing is extracted, and a caller cannot forget it.
    checkPublisherChecksum(pin, await publisherChecksumText(pin, opts));
    gz = await gunzipToTempFile(fetched.path, {
      cacheDir: opts.cacheDir,
      maxExpandedBytes: opts.maxExpandedBytes,
      ratioMinBytes: opts.ratioMinBytes,
      maxRatio: opts.maxRatio,
    });
    const tar = fs.readFileSync(gz.path);
    const entries = readTarBounded(tar, opts);
    const counts = extractTar(entries, opts.destDir, { repoRoot: opts.repoRoot, pinSha256: pin.sha256 });
    return { counts, entries: entries.length, expandedBytes: gz.expandedBytes, sha256: fetched.sha256 };
  } finally {
    if (gz) { try { fs.unlinkSync(gz.path); } catch { /* already gone */ } }
    try { fs.unlinkSync(fetched.path); } catch { /* already gone */ }
  }
}

/**
 * A text body is read as a stream and the cap is enforced while reading. Security's probe sent 5 MB and the earlier
 * version buffered all of it before refusing; a cap checked after res.text() is not a cap.
 */
async function readTextBounded(res, { cap, url, stallMs }) {
  if (!res.body || typeof res.body[Symbol.asyncIterator] !== 'function') {
    throw new Error(`xtensa fetch: "${url}" returned no readable body`);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of withStall(res.body, stallMs)) {
    const buf = Buffer.from(chunk);
    bytes += buf.length;
    if (bytes > cap) throw new Error(`xtensa fetch: "${url}" returned more than the ${cap}-byte cap; refusing to read further`);
    chunks.push(buf);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), bytes };
}

/**
 * Fetch a small text resource with the same redirect discipline as the tarball: each hop's host allowlisted, the hop
 * count capped, and only a 200 accepted. Used for the publisher's checksum file, which GitHub redirects to its object
 * host exactly like the asset itself.
 */
export async function fetchText(url, opts = {}) {
  const allowedHosts = opts.allowedHosts ?? ALLOWED_HOSTS;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('xtensa fetch: no fetch implementation available');
  let current = checkUrlAllowed(url, allowedHosts);
  let hops = 0;
  for (;;) {
    const res = await fetchImpl(current.toString(), { redirect: 'manual', signal: AbortSignal.timeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS) });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers?.get ? res.headers.get('location') : null;
      if (!location) throw new Error(`xtensa fetch: redirect ${res.status} from "${current}" carries no location`);
      const next = checkUrlAllowed(new URL(location, current).toString(), allowedHosts);
      hops += 1;
      checkRedirect(current.hostname, next.hostname, hops, allowedHosts);
      current = next;
      continue;
    }
    if (res.status !== 200) throw new Error(`xtensa fetch: "${current}" answered ${res.status}; only a 200 is a fetch`);
    const cap = opts.maxBytes ?? MAX_CHECKSUM_BYTES;
    const { text, bytes } = await readTextBounded(res, { cap, url: current.toString(), stallMs: opts.stallMs ?? FETCH_STALL_MS });
    return { url: current.toString(), text, bytes };
  }
}
