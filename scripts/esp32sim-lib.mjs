// Pure helpers for the optional esp32sim engine add-on (no network, no build). Used by fetch-esp32sim.mjs and tests.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readMemoryLimits, setMemoryMax } from './wasm-limits.mjs';
import { createRequire } from 'node:module';
const { validatePolicy } = createRequire(import.meta.url)('../desktop/esp32simRom.cjs');

export const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/** Throws on a malformed pin file. Returns it unchanged when valid. */
export function validatePin(pin) {
  const bad = (m) => { throw new Error(`esp32sim pin.json: ${m}`); };
  if (!pin || typeof pin !== 'object') bad('not an object');
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(pin.repo || '')) bad('repo must be an https github .git url');
  if (!/^[0-9a-f]{40}$/.test(pin.commit || '')) bad('commit must be a full 40-char sha');
  if (!['MIT', 'Apache-2.0'].includes(pin.license)) bad('license must be MIT or Apache-2.0');
  if (!Array.isArray(pin.patches)) bad('patches must be a list');
  for (const p of pin.patches) {
    if (typeof p.file !== 'string' || p.file.includes('..') || path.isAbsolute(p.file)) bad(`unsafe patch path ${p.file}`);
    if (!/^[0-9a-f]{64}$/.test(p.sha256 || '')) bad(`patch ${p.file} needs a sha256`);
  }
  if (!Array.isArray(pin.outputs) || !pin.outputs.length) bad('outputs missing');
  for (const o of pin.outputs) if (o.includes('..') || path.isAbsolute(o)) bad(`unsafe output path ${o}`);
  if (!Number.isInteger(pin.memoryMaxPages) || pin.memoryMaxPages < 64 || pin.memoryMaxPages > 2048) bad('memoryMaxPages must be an integer 64..2048 (64 KiB pages)');
  if (pin.romElfs !== undefined) validatePolicy(pin.romElfs);
  return pin;
}

/** Check every pinned patch file against its recorded hash. Returns a list of problems (empty = ok). */
export function checkPatches(pin, engineDir) {
  const problems = [];
  for (const p of pin.patches) {
    const f = path.join(engineDir, p.file);
    if (!fs.existsSync(f)) problems.push(`missing patch ${p.file}`);
    else if (sha256File(f) !== p.sha256) problems.push(`patch ${p.file} does not match its pinned sha256`);
  }
  return problems;
}

/** Is the engine installed under `dest` and does it match the pin? Never throws. */
export function installStatus(pin, dest) {
  try {
    const f = path.join(dest, 'install.json');
    if (!fs.existsSync(f)) return { installed: false, reason: 'not installed' };
    const m = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (m.commit !== pin.commit) return { installed: false, reason: 'installed commit differs from the pin' };
    const want = pin.patches.map((p) => p.sha256).join(',');
    if ((m.patchSha256 || []).join(',') !== want) return { installed: false, reason: 'installed patches differ from the pin' };
    for (const o of pin.outputs) {
      const out = path.join(dest, path.basename(o));
      if (!fs.existsSync(out)) return { installed: false, reason: `missing ${path.basename(o)}` };
      if (m.files?.[path.basename(o)] !== sha256File(out)) return { installed: false, reason: `${path.basename(o)} changed since install` };
    }
    // The installed engine must itself declare a linear-memory maximum within the pinned bound (an install from before this
    // rule, or a hand-copied module without one, is reported as not installed).
    const wasmOut = pin.outputs.find((o) => o.endsWith('.wasm'));
    if (wasmOut) {
      const lim = readMemoryLimits(new Uint8Array(fs.readFileSync(path.join(dest, path.basename(wasmOut)))));
      if (lim.max === null || lim.max > pin.memoryMaxPages) return { installed: false, reason: 'installed engine declares no memory maximum within the pinned bound: run npm run esp32sim:fetch' };
    }
    return { installed: true, reason: 'ok', manifest: m };
  } catch (e) {
    return { installed: false, reason: `unreadable install: ${e.message}` };
  }
}

/**
 * Installs the build outputs from `src` into `dest`. The wasm gets its linear-memory maximum declared (scripts/wasm-limits.mjs), so
 * the installed module, not just the pinned upstream binary, carries the cap; the recorded hash is of the installed file and the
 * upstream build hash is kept as provenance. install.json is removed first and written last, so a refused or interrupted
 * install is never reported as installed. Deterministic: the same build output always gives the same installed bytes.
 */
export function installBuiltOutputs(pin, src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.rmSync(path.join(dest, 'install.json'), { force: true });
  const files = {}; const built = {};
  for (const o of pin.outputs) {
    const from = path.join(src, o);
    if (!fs.existsSync(from)) throw new Error(`build did not produce ${o}`);
    const to = path.join(dest, path.basename(o));
    if (to.endsWith('.wasm')) {
      const raw = new Uint8Array(fs.readFileSync(from));
      built[path.basename(o)] = crypto.createHash('sha256').update(raw).digest('hex');
      const patched = setMemoryMax(raw, pin.memoryMaxPages);
      if (!WebAssembly.validate(patched)) throw new Error('the transformed engine is not a valid WebAssembly module');
      fs.writeFileSync(to, patched);
    } else fs.copyFileSync(from, to);
    files[path.basename(o)] = sha256File(to);
  }
  fs.writeFileSync(path.join(dest, 'install.json'), JSON.stringify({ name: pin.name, commit: pin.commit, license: pin.license, patchSha256: pin.patches.map((p) => p.sha256), files, builtSha256: built, memoryMaxPages: pin.memoryMaxPages, accuracyLabel: pin.accuracyLabel, builtAt: new Date().toISOString() }, null, 2) + '\n');
  return files;
}
