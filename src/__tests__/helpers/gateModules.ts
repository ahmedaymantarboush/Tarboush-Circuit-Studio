// The modules a temp-root copy of the gate needs: gate-all.mjs (or any entry) plus everything it imports, transitively, through
// relative specifiers. The walk itself lives in scripts/gate-modules.mjs, because the driver hashes its own closure with it and a
// second copy here would be the same list-shaped defect in a new place. This file only adds the copy.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

type Modules = {
  gateModuleClosure: (root: string, entry?: string) => string[];
  gateModuleDigest: (root: string, entry?: string) => { digest: string; files: string[] };
};

/**
 * The one walker, loaded from THIS repo rather than from the tree being walked, so a synthetic tree needs no copy of it.
 * This requires an ES module from CommonJS, which Node only allows from 22.12; package.json's engines field says so, because
 * an older Node would fail here with ERR_REQUIRE_ESM instead of a message about what is missing.
 */
const modulesAt = (): Modules => createRequire(import.meta.url)(path.join(path.resolve(__dirname, '../../..'), 'scripts/gate-modules.mjs')) as Modules;

/** Every file the entry point loads, as paths relative to `root`. */
export function gateModuleClosure(root: string, entry = 'scripts/gate.mjs'): string[] {
  return modulesAt().gateModuleClosure(root, entry);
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
