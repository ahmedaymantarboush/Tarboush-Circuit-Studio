// The modules a temp-root copy of scripts/gate.mjs needs: gate.mjs itself plus everything it imports, transitively, through
// relative specifiers. Derived from the imports rather than kept as a list, because a hand-kept list goes stale the moment a gate
// module is added. On 2026-12-14 gate-print-log.mjs was added and four suites, each carrying its own list, had to be fixed by
// hand; three of them had gone red at rc 1 with 22 cases failing on a module that would not load in the temp root. A copy taken
// from this closure cannot go stale: the new module is in it because gate.mjs imports it.
import fs from 'node:fs';
import path from 'node:path';

/** `from './x.mjs'` in an import or a re-export, and the bare `import './x.mjs'` / `import('./x.mjs')` forms. */
const RELATIVE_SPECIFIERS = [/\bfrom\s*['"](\.[^'"]*)['"]/g, /\bimport\s*\(?\s*['"](\.[^'"]*)['"]/g];

/**
 * Every file the gate entry point loads, as paths relative to `root`, entry first. Relative specifiers are followed; `node:`
 * builtins and package names are not, since the temp root resolves those from the real install.
 */
export function gateModuleClosure(root: string, entry = 'scripts/gate.mjs'): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const rel = queue.shift() as string;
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

/** Copies the whole closure into `dir`, at the same paths, and returns what it copied. */
export function copyGateModules(root: string, dir: string, entry = 'scripts/gate.mjs'): string[] {
  const copied = gateModuleClosure(root, entry);
  for (const rel of copied) {
    const to = path.join(dir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, rel), to);
  }
  return copied;
}
