// A known-gaps row may cite the code it describes. The checker runs on a COPY of the repo in tests, and that copy has no src/, so
// before this guard a row whose evidence was src/... passed in the real tree and failed in every copy (it cost two agents a gate
// each). Guard: a code path that exists in the real repo must also pass in the copy; a path that exists nowhere must still fail;
// and a docs path (which tests mutate) is resolved only against the copy, so deleting it there is still caught.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { copiedRoot, realRoot, removeRoot, runScript } from './helpers/repoFixture';

const roots: string[] = [];
afterEach(() => { for (const r of roots.splice(0)) removeRoot(r); });
const withEvidence = (evidence: string, mutate?: (root: string) => void) => {
  const root = copiedRoot(); roots.push(root);
  const p = path.join(root, 'docs/ledgers/known-gaps.json');
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  j.entries[0].evidence = evidence;
  fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
  mutate?.(root);
  return runScript(root, 'check-ledgers.mjs');
};

describe('known-gaps evidence resolves the same in a fixture copy as in the repo', () => {
  it('a path under src/ that exists in the real repo but not in the copy is accepted', () => {
    const rel = 'src/simulation/esp32sim/moduleAbi.ts';
    expect(fs.existsSync(path.join(realRoot, rel))).toBe(true);
    const root = copiedRoot(); roots.push(root);
    expect(fs.existsSync(path.join(root, rel))).toBe(false); // the premise: the copy does not hold it
    expect(withEvidence(rel).status).toBe(0);
  });
  it('a path under scripts/ that exists in the real repo is accepted too', () => {
    expect(withEvidence('scripts/xtensa-blink.mjs').status).toBe(0);
  });
  it('a code path that exists nowhere is still rejected', () => {
    const r = withEvidence('src/does/not/exist.ts');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/evidence path "src\/does\/not\/exist\.ts" does not exist/);
  });
  it('a docs path removed from the copy is still rejected, even though the real repo has it', () => {
    const rel = 'docs/notes/xtensa-blink.md';
    expect(fs.existsSync(path.join(realRoot, rel))).toBe(true);
    const r = withEvidence(rel, (root) => fs.rmSync(path.join(root, rel)));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/does not exist/);
  });
  it('a "./docs/..." spelling cannot dodge the docs rule once the file is removed from the copy', () => {
    const rel = 'docs/notes/xtensa-blink.md';
    const r = withEvidence('./' + rel, (root) => fs.rmSync(path.join(root, rel)));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/does not exist/);
  });
  it('evidence that leaves the tree or is absolute is rejected', () => {
    for (const ev of ['../../../../etc/hostname', '../circuit-studio/package.json', 'src/../../package.json', '/etc/hostname', 'C:/Windows/win.ini']) {
      const r = withEvidence(ev);
      expect(r.status, ev).toBe(1);
    }
  });
  it('untracked or machine-local paths are not borrowed from the real repo', () => {
    for (const ev of ['node_modules/.package-lock.json', '.git/HEAD', 'desktop/vendor/esp32sim/install.json']) {
      const r = withEvidence(ev);
      expect(r.status, ev).toBe(1);
    }
  });
  it('an untracked file under src/ is not borrowed from the real repo, even though it exists there', () => {
    const rel = 'src/zz-untracked-ledger-evidence.ts';
    const abs = path.join(realRoot, rel);
    fs.writeFileSync(abs, '// temporary, created by the test\n');
    try {
      expect(fs.existsSync(abs)).toBe(true);
      const r = withEvidence(rel);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/does not exist/);
    } finally { fs.rmSync(abs, { force: true }); }
  });
});
