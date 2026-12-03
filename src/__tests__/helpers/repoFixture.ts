// Fixtures for tests of the repo scripts (lint, check-ledgers, check-parts, new-part). They run the real scripts against a
// COPY of the files they read, in the OS temp folder, through TARBOUSH_REPO_ROOT. Nothing is ever written to the real repo,
// so these tests cannot disturb other tests that run in parallel.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const realRoot = path.resolve(__dirname, '../../..');
const COPY = ['docs', 'spikes', 'src/parts', 'public', 'desktop', 'src/assets', 'engines', 'package.json'];

/** An empty temp repo root (for lint). */
export function emptyRoot(): string { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-fixture-'))); }
/** A temp repo root holding a copy of what the ledger and part checks read. */
export function copiedRoot(): string {
  const dir = emptyRoot();
  for (const rel of COPY) {
    const from = path.join(realRoot, rel); if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.cpSync(from, path.join(dir, rel), { recursive: true, filter: (s) => !s.includes('node_modules') && !s.includes('desktop/vendor') && !s.includes('desktop/dist') });
  }
  return dir;
}
export const removeRoot = (dir: string) => fs.rmSync(dir, { recursive: true, force: true });
/** Runs a script from the real scripts/ folder against `root`. */
export const runScript = (root: string, script: string, ...args: string[]) =>
  spawnSync(process.execPath, [path.join(realRoot, 'scripts', script), ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, TARBOUSH_REPO_ROOT: root } });
