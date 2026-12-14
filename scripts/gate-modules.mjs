// The gate's own modules: which files the driver actually loads, and one digest over all of them.
//
// The driver sha used to be a hash of scripts/gate-all.mjs alone, so a change to gate-run-names.mjs, gate-plan.mjs or
// gate-print-log.mjs left it identical and a summary's driver sha could not pin the gate's own modules. It is the number a
// pack quotes as provenance, so it has to cover the code that ran, not the entry file. This is also the one implementation of
// the walk: src/__tests__/helpers/gateModules.ts delegates here rather than keeping a second copy, because a second copy of a
// list-shaped decision is the defect that list caused in the first place.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Two forms: a `from` clause whose specifier starts with a dot (an import or a re-export), and a bare import of a dotted
// specifier with no binding. The walk reads text, so a comment that spells a specifier out literally is followed as if it were
// an import: keep example specifiers out of comments in these files.
const RELATIVE_SPECIFIERS = [/\bfrom\s*['"](\.[^'"]*)['"]/g, /\bimport\s*\(?\s*['"](\.[^'"]*)['"]/g];

/** Every file the entry point loads, as paths relative to `root`, entry included. Builtins and packages are not followed. */
export function gateModuleClosure(root, entry = 'scripts/gate-all.mjs') {
  const seen = new Set();
  const queue = [entry];
  while (queue.length > 0) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) throw new Error(`${rel} is imported by the gate but is not in the tree`);
    seen.add(rel);
    const src = fs.readFileSync(abs, 'utf8');
    for (const pattern of RELATIVE_SPECIFIERS) {
      for (const match of src.matchAll(pattern)) {
        const target = path.relative(root, path.resolve(path.dirname(abs), match[1]));
        if (!target.startsWith('..') && !seen.has(target)) queue.push(target);
      }
    }
  }
  return [...seen].sort();
}

/** One sha256 over the closure: each path and each file's bytes, in the closure's sorted order. */
export function gateModuleDigest(root, entry = 'scripts/gate-all.mjs') {
  const files = gateModuleClosure(root, entry);
  const h = createHash('sha256');
  for (const rel of files) {
    h.update(rel);
    h.update('\0');
    h.update(fs.readFileSync(path.join(root, rel)));
    h.update('\0');
  }
  return { digest: h.digest('hex'), files };
}
