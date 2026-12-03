// Pure, testable pieces of the Xtensa toolchain fetch (docs/notes/xtensa-toolchain-fetch.md): the pin and its host
// allowlist, the byte check, the bounded tar reader and the cache location. No network here, so every refusal is
// testable with a fixture instead of trusted as a comment.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const HEX64 = /^[0-9a-f]{64}$/;
const PIN_FIELDS = ['name', 'version', 'url', 'sha256', 'licence', 'fetched'];

/** The only hosts a toolchain fetch may touch: the Espressif release host and the hosts GitHub redirects assets to. */
export const ALLOWED_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'dl.espressif.com'];
export const MAX_REDIRECT_HOPS = 3;
/** Compressed bytes a single fetch may pull, and the wall clock it may take. */
export const MAX_COMPRESSED_BYTES = 512 * 1024 * 1024;
/**
 * Expanded bytes a single fetch may produce. Measured, not guessed: the pinned toolchain is 169,923,417 bytes compressed
 * and 581,447,680 bytes expanded (3.4:1), so a 512 MiB cap refused the real archive. 2 GiB leaves room for the other
 * host variants and still bounds a bomb together with MAX_EXPANSION_RATIO (20:1; the real archive is 3.4:1, so a real
 * toolchain is comfortable and a bomb is caught by the ratio long before the absolute cap).
 */
export const MAX_EXPANDED_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_EXPANSION_RATIO = 20;
export const FETCH_TIMEOUT_MS = 15 * 60 * 1000;

/** The pin must be complete before anything is fetched: a value nobody recorded is worse than no value. */
export function validatePin(pin, allowedHosts = ALLOWED_HOSTS) {
  if (!pin || typeof pin !== 'object') throw new Error('xtensa pin: not an object');
  for (const field of PIN_FIELDS) {
    const v = pin[field];
    if (typeof v !== 'string' || !v.trim()) throw new Error(`xtensa pin: ${field} is missing or empty`);
  }
  if (!HEX64.test(pin.sha256)) throw new Error(`xtensa pin: sha256 must be 64 lowercase hex characters, got "${pin.sha256}"`);
  let url;
  try { url = new URL(pin.url); } catch { throw new Error(`xtensa pin: url is not a URL: "${pin.url}"`); }
  if (url.protocol !== 'https:') throw new Error(`xtensa pin: url must be https, got ${url.protocol}`);
  if (!allowedHosts.includes(url.hostname)) {
    throw new Error(`xtensa pin: host "${url.hostname}" is not one of the allowlisted hosts (${allowedHosts.join(', ')})`);
  }
  return pin;
}

/** Every hop of a redirect chain must land on an allowlisted host, and the chain must be short. */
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

const field = (header, off, len) => header.toString('ascii', off, off + len).split('\0')[0].trim();
// Names are read without trimming: a trailing space is part of the name and must be seen (and refused), not tidied away.
// latin1 keeps every byte, so a high byte in a name is seen as non-ASCII instead of being masked into a plain letter.
const nameField = (header, off, len) => header.toString('latin1', off, off + len).split('\0')[0];
const OCTAL = /^[0-7]*$/;
/** Regular file, directory and symlink are the only member types a toolchain archive may contain. */
const ALLOWED_TYPES = new Set(['0', '\0', '5', '2']);
const REFUSED_TYPE_NAMES = { '1': 'hardlink', '3': 'character device', '4': 'block device', '6': 'fifo', L: 'GNU long-name', K: 'GNU long-link', x: 'pax extended header', g: 'pax global header' };

/** Modes are normalised, never taken from the archive: no setuid/setgid/sticky, no group or world write. */
function safeMode(raw) {
  const n = parseInt(raw, 8);
  const bits = Number.isFinite(n) ? n : 0o644;
  return ((bits & 0o100) ? 0o755 : 0o644).toString(8).padStart(4, '0');
}

/** A member name must already be normalised: no '.', no empty segments, no trailing slash. Anything else is refused. */
function normaliseName(name) {
  const segs = name.split('/').filter((seg) => seg !== '' && seg !== '.');
  return segs.join('/');
}

const RESERVED = new Set(['CON', 'PRN', 'AUX', 'NUL', ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`)]);

function checkName(name) {
  if (name.includes('\0')) throw new Error('xtensa tar: member name contains a NUL');
  if (/[^\x20-\x7e]/.test(name)) throw new Error(`xtensa tar: member name "${name}" is not ASCII, and toolchain names always are`);
  for (const seg of name.split('/')) {
    if (seg === '.' || seg === '..') continue;
    if (seg.endsWith('.') || seg.endsWith(' ')) throw new Error(`xtensa tar: member name "${name}" has a trailing dot or space`);
    if (RESERVED.has(seg.split('.')[0].toUpperCase())) throw new Error(`xtensa tar: member name "${name}" uses the reserved name "${seg}"`);
  }
  if (name.includes('\\')) throw new Error(`xtensa tar: member name "${name}" contains a backslash`);
  if (/^[A-Za-z]:/.test(name)) throw new Error(`xtensa tar: member name "${name}" is a Windows drive path`);
  if (name.startsWith('/') || path.posix.isAbsolute(name)) throw new Error(`xtensa tar: absolute member path "${name}"`);
  if (name.split('/').includes('..')) throw new Error(`xtensa tar: member path "${name}" climbs out with ..`);
}

/**
 * Read a ustar archive with limits. Refuses what a plain `tar` would happily write: hardlinks and device nodes,
 * extended headers that hide the real path, an unchecked ustar prefix, members whose parent passes through a symlink,
 * duplicates, odd names, corrupt header checksums, and an expanded size over the cap.
 */
export function readTarBounded(bytes, opts = {}) {
  const maxExpandedBytes = opts.maxExpandedBytes ?? MAX_EXPANDED_BYTES;
  const entries = [];
  const seen = new Set();
  const seenLower = new Set();
  const symlinkPaths = new Set();
  let expanded = 0;
  let off = 0;
  while (off + 512 <= bytes.length) {
    const header = bytes.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    // The checksum is the sum of the header with its own field read as spaces: a corrupt header must not read as valid.
    const stated = field(header, 148, 8);
    if (!OCTAL.test(stated)) throw new Error(`xtensa tar: header checksum "${stated}" is not octal`);
    const copy = Buffer.from(header);
    copy.write('        ', 148, 'ascii');
    const actual = copy.reduce((a, b) => a + b, 0);
    if (parseInt(stated, 8) !== actual) throw new Error(`xtensa tar: header checksum ${stated} does not match the header (${actual.toString(8)})`);
    const type = header.toString('ascii', 156, 157);
    const rawName = nameField(header, 0, 100);
    if (REFUSED_TYPE_NAMES[type]) throw new Error(`xtensa tar: member type "${type}" (${REFUSED_TYPE_NAMES[type]}) is refused`);
    if (!ALLOWED_TYPES.has(type)) throw new Error(`xtensa tar: unknown member type "${type}"`);
    const prefix = nameField(header, 345, 155);
    const name = prefix ? `${prefix}/${rawName}` : rawName;
    const link = nameField(header, 157, 100);
    const size = parseInt(field(header, 124, 12) || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error(`xtensa tar: member "${name}" has an unreadable size`);
    off += 512;
    if (off + size > bytes.length) throw new Error(`xtensa tar: member "${name}" is truncated (${bytes.length - off} bytes of ${size})`);
    const data = bytes.subarray(off, off + size);
    off += Math.ceil(size / 512) * 512;
    checkName(name);
    const normalised = normaliseName(name);
    if (normalised !== name) throw new Error(`xtensa tar: member "${name}" is not a normalised path (would be "${normalised}")`);
    if (seen.has(name)) throw new Error(`xtensa tar: duplicate member "${name}"`);
    const lower = name.toLowerCase();
    if (seenLower.has(lower)) throw new Error(`xtensa tar: duplicate member "${name}" (case-insensitively)`);
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/').toLowerCase();
      if (symlinkPaths.has(parent)) throw new Error(`xtensa tar: member "${name}" passes through the symlink "${parent}"`);
      if (seenLower.has(parent)) throw new Error(`xtensa tar: member "${name}" sits below the file member "${parent}"`);
    }
    if (type === '2') {
      if (link === '') throw new Error(`xtensa tar: symlink "${name}" has an empty target`);
      if (link.includes('\\')) throw new Error(`xtensa tar: symlink "${name}" -> "${link}" contains a backslash`);
      if (/^[A-Za-z]:/.test(link)) throw new Error(`xtensa tar: symlink "${name}" -> "${link}" is a drive-relative target`);
      if (link === name) throw new Error(`xtensa tar: symlink "${name}" points at itself`);
      const linkSegs = link.split('/').filter((seg) => seg !== '');
      if (path.posix.isAbsolute(link) || linkSegs.includes('..')) {
        throw new Error(`xtensa tar: symlink "${name}" -> "${link}" points outside the archive`);
      }
      const resolvedSegs = [...path.posix.dirname(name).split('/').filter((seg) => seg !== '' && seg !== '.'), ...linkSegs];
      for (let i = 1; i <= resolvedSegs.length; i++) {
        const walked = resolvedSegs.slice(0, i).join('/').toLowerCase();
        if (symlinkPaths.has(walked)) throw new Error(`xtensa tar: symlink "${name}" -> "${link}" passes through the symlink "${walked}"`);
      }
      const selfLower = name.toLowerCase();
      for (const earlier of seenLower) {
        if (earlier.startsWith(`${selfLower}/`)) throw new Error(`xtensa tar: symlink "${name}" would capture the earlier member "${earlier}"`);
      }
      symlinkPaths.add(selfLower);
    }
    expanded += size;
    if (expanded > maxExpandedBytes) throw new Error(`xtensa tar: expanded size ${expanded} is over the cap ${maxExpandedBytes}`);
    seen.add(name);
    seenLower.add(lower);
    entries.push({ path: name, type, link, size, mode: safeMode(field(header, 100, 8)), data });
  }
  return entries;
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/** The toolchain cache must live outside the repo and must not be an ancestor of it: resolved, not compared as text. */
export function cacheRoot(cacheDir, repoRoot) {
  const cache = real(cacheDir);
  const repo = real(repoRoot);
  const rel = path.relative(repo, cache);
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  const ancestor = path.relative(cache, repo);
  const isAncestor = ancestor === '' || (!ancestor.startsWith('..') && !path.isAbsolute(ancestor));
  if (inside) throw new Error(`xtensa cache: ${cacheDir} resolves inside the repo (${repo}); the cache must live outside the repo`);
  if (isAncestor) throw new Error(`xtensa cache: ${cacheDir} is an ancestor of the repo (${repo}); the cache must live outside the repo`);
  return cacheDir;
}
