// A corpus dump is a run artifact, not a source file, so the run that writes one must not point inside the repository: the gate's
// scan cannot see a dump under a path .gitignore covers (.cache/, dist/, coverage/ and the rest), so a dump directory inside the tree
// would be written where the guard is blind. This refuses that configuration at the only place that writes one, naming both paths.
import { resolve, sep } from 'node:path';

/** Throws when `dir` resolves inside `root` (or is `root` itself). Returns the resolved directory when it does not. */
export function dumpDirOutside(root: string, dir: string): string {
  const r = resolve(root);
  const d = resolve(dir);
  if (d === r || d.startsWith(r.endsWith(sep) ? r : r + sep)) {
    throw new Error(`CORPUS_DUMP_DIR resolves inside the repository: ${d} is under ${r}. A corpus dump is a run artifact and the gate cannot see one written under a path .gitignore covers, so this run stops instead of leaving one there. Point it outside the tree, for example /tmp/dump-a.`);
  }
  return d;
}
