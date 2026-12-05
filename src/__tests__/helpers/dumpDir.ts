// A corpus dump is a run artifact, not a source file, so the run that writes one must not point inside the repository: the gate's
// scan cannot see a dump under a path .gitignore covers (.cache/, dist/, coverage/ and the rest), so a dump directory inside the tree
// would be written where the guard is blind. This refuses that configuration at the only place that writes one, naming both paths.
//
// Both sides are resolved through symlinks before they are compared. resolve() alone is a string operation, so a path typed through a
// symlinked home directory, or through an alias to the checkout, is a different string from the directory it really lands in and would
// be allowed; the logical path a shell prints in PWD is exactly how someone would type it. A directory that does not exist yet is
// resolved through its nearest existing ancestor, because the run creates it.
import { realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

/** The real path of `p`, following symlinks as far as the path exists and keeping the rest as written. */
function realish(p: string): string {
  const rest: string[] = [];
  for (let d = resolve(p); ;) {
    try { return rest.length ? join(realpathSync(d), ...rest) : realpathSync(d); } catch {
      const up = dirname(d);
      if (up === d) return resolve(p);
      rest.unshift(basename(d));
      d = up;
    }
  }
}

/** Throws when `dir` resolves inside `root` (or is `root` itself), following symlinks on both sides. Returns `dir` when it does not. */
export function dumpDirOutside(root: string, dir: string): string {
  const r = realish(root);
  const d = realish(dir);
  if (d === r || d.startsWith(r.endsWith(sep) ? r : r + sep)) {
    throw new Error(`CORPUS_DUMP_DIR resolves inside the repository: ${d} is under ${r}. A corpus dump is a run artifact and the gate cannot see one written under a path .gitignore covers, so this run stops instead of leaving one there. Point it outside the tree, for example /tmp/dump-a.`);
  }
  return resolve(dir);
}
