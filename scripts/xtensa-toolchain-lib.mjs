// Pure, testable pieces of the Xtensa toolchain fetch (docs/notes/xtensa-toolchain-fetch.md): the pin, the byte check,
// the bounded tar reader and the cache location. No network here, so every guard can be tested with fixtures.
import { createHash } from 'node:crypto';
import path from 'node:path';

const HEX64 = /^[0-9a-f]{64}$/;
const PIN_FIELDS = ['name', 'version', 'url', 'sha256', 'licence', 'fetched'];

/** The pin must be complete before anything is fetched: a value nobody recorded is worse than no value. */
export function validatePin(pin) {
  if (!pin || typeof pin !== 'object') throw new Error('xtensa pin: not an object');
  for (const field of PIN_FIELDS) {
    const v = pin[field];
    if (typeof v !== 'string' || !v.trim()) throw new Error(`xtensa pin: ${field} is missing or empty`);
  }
  if (!HEX64.test(pin.sha256)) throw new Error(`xtensa pin: sha256 must be 64 lowercase hex characters, got "${pin.sha256}"`);
  let url;
  try { url = new URL(pin.url); } catch { throw new Error(`xtensa pin: url is not a URL: "${pin.url}"`); }
  if (url.protocol !== 'https:') throw new Error(`xtensa pin: url must be https, got ${url.protocol}`);
  return pin;
}

/** The bytes are checked against the pin, never against a hash that came down with them. */
export function checkSha256(bytes, expected) {
  if (!HEX64.test(String(expected))) throw new Error(`xtensa: the expected sha256 is not 64 hex characters: "${expected}"`);
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== expected) throw new Error(`xtensa: the downloaded bytes hash to ${got} but the pin says ${expected}; nothing was extracted`);
  return true;
}

const field = (header, off, len) => header.toString('ascii', off, off + len).split('\0')[0].trim();

/**
 * Read a ustar archive with limits, refusing what a plain `tar` would happily write: absolute member paths, members
 * that climb out with `..`, and symlinks whose target leaves the archive. Returns the members it accepted.
 */
export function readTarBounded(bytes, opts = {}) {
  const maxExpandedBytes = opts.maxExpandedBytes ?? 512 * 1024 * 1024;
  const entries = [];
  let expanded = 0;
  let off = 0;
  while (off + 512 <= bytes.length) {
    const header = bytes.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = field(header, 0, 100);
    const link = field(header, 157, 100);
    const type = header.toString('ascii', 156, 157);
    const size = parseInt(field(header, 124, 12) || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error(`xtensa tar: member "${name}" has an unreadable size`);
    off += 512;
    const data = bytes.subarray(off, Math.min(off + size, bytes.length));
    off += Math.ceil(size / 512) * 512;
    if (name.startsWith('/') || path.posix.isAbsolute(name)) throw new Error(`xtensa tar: absolute member path "${name}"`);
    if (name.split('/').includes('..')) throw new Error(`xtensa tar: member path "${name}" climbs out with ..`);
    if (type === '2') {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(name), link));
      if (path.posix.isAbsolute(link) || target === '..' || target.startsWith('../')) {
        throw new Error(`xtensa tar: symlink "${name}" -> "${link}" points outside the archive`);
      }
    }
    expanded += size;
    if (expanded > maxExpandedBytes) throw new Error(`xtensa tar: expanded size ${expanded} is over the cap ${maxExpandedBytes}`);
    entries.push({ path: name, type, link, size, data });
  }
  return entries;
}

/** The toolchain cache must live outside the repo: it is never committed, never bundled, and never inside a build tree. */
export function cacheRoot(cacheDir, repoRoot) {
  const rel = path.relative(path.resolve(repoRoot), path.resolve(cacheDir));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(`xtensa cache: ${cacheDir} is inside the repo (${repoRoot}); the cache must live outside the repo`);
  }
  return cacheDir;
}
