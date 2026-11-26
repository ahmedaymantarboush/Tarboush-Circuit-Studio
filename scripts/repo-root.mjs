// The folder the repo scripts check. Default: this repository. Tests set TARBOUSH_REPO_ROOT to a temp copy so they
// never write into the real tree (which other tests read in parallel).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = process.env.TARBOUSH_REPO_ROOT
  ? path.resolve(process.env.TARBOUSH_REPO_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
