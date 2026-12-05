// A known-gaps row may cite the code it describes. The checker runs on a COPY of the repo in tests, and that copy has no src/, so
// before this guard a row whose evidence was src/... passed in the real tree and failed in every copy (it cost two agents a gate
// each). Guard: a code path that exists in the real repo must also pass in the copy; a path that exists nowhere must still fail;
// and a docs path (which tests mutate) is resolved only against the copy, so deleting it there is still caught.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
  it('a path under server/ that the copy does not hold is accepted, and one that exists nowhere is not', () => {
    const rel = 'server/idfBuild.mjs';
    expect(fs.existsSync(path.join(realRoot, rel))).toBe(true);
    expect(fs.existsSync(path.join(copiedRoot(), rel))).toBe(false); // the copy holds no server/
    expect(withEvidence(rel).status).toBe(0);
    const r = withEvidence('server/does/not/exist.mjs');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/evidence path "server\/does\/not\/exist\.mjs" does not exist/);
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
  it('an untracked file under src/ is not borrowed from the checker\'s repo, a tracked one is (throwaway git repo, the real tree is not written)', () => {
    // a copy of the checker inside its own temporary git repository: one tracked and one untracked file under src/
    const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-evidence-repo-'))); roots.push(repo);
    fs.cpSync(path.join(realRoot, 'scripts'), path.join(repo, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'desktop')); fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(repo, 'desktop/esp32simRom.cjs'));
    fs.mkdirSync(path.join(repo, 'src')); fs.writeFileSync(path.join(repo, 'src/tracked-evidence.ts'), '// tracked\n'); fs.writeFileSync(path.join(repo, 'src/untracked-evidence.ts'), '// untracked\n');
    const git = (...a: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: repo, encoding: 'utf8' });
    expect(git('init', '-q').status).toBe(0); expect(git('add', 'src/tracked-evidence.ts', 'scripts', 'desktop').status).toBe(0); expect(git('commit', '-q', '-m', 'fixture').status).toBe(0);
    expect(git('ls-files', '--error-unmatch', 'src/untracked-evidence.ts').status).not.toBe(0); // the premise: git does not track it
    const run = (evidence: string) => {
      const root = copiedRoot(); roots.push(root);
      const p = path.join(root, 'docs/ledgers/known-gaps.json'); const j = JSON.parse(fs.readFileSync(p, 'utf8')); j.entries[0].evidence = evidence; fs.writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
      return spawnSync(process.execPath, [path.join(repo, 'scripts/check-ledgers.mjs')], { cwd: root, encoding: 'utf8', env: { ...process.env, TARBOUSH_REPO_ROOT: root } });
    };
    // other rows cite real src/ files this throwaway repo does not hold, so judge only the row under test
    expect(run('src/tracked-evidence.ts').stderr).not.toMatch(/known-gaps\.json [\w-]+: evidence path "src\/tracked-evidence\.ts"/);
    expect(run('src/untracked-evidence.ts').stderr).toMatch(/evidence path "src\/untracked-evidence\.ts" does not exist/);
  });
});
