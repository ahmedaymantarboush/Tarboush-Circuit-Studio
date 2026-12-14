// @vitest-environment node
// gate.mjs is spawned inside a temp package root by gateLock, gateDumpGuard, gatePlan and esp32simFixture, and each of those suites
// kept its own hand-written list of the gate modules to copy in. On 2026-12-14 gate-print-log.mjs was added to gate.mjs's imports:
// three of the four lists went stale and those suites failed, 22 cases at rc 1, on a module the temp root did not have. The one list
// that was updated by hand only stayed green because a person remembered to update it. The copy is now derived from gate.mjs's own
// imports (helpers/gateModules), and the cases below fail when that derivation breaks rather than when a list does: a walker that
// stops after one hop, skips a bare `import './x.mjs'`, or drops a module it cannot read.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realRoot } from './helpers/repoFixture';
import { copyGateModules, gateModuleClosure } from './helpers/gateModules';

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/** A package root holding only a gate entry point and the modules it names, for walking a graph this repo does not have. */
function tree(files: Record<string, string>): string {
  const dir = tmp('gate-modules-');
  for (const [rel, src] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), src);
  }
  return dir;
}

describe('the modules a temp-root copy of the gate needs', () => {
  it('follows the imports through a second hop, and leaves builtins and packages alone', () => {
    const dir = tree({
      'scripts/gate.mjs': "import fs from 'node:fs';\nimport pkg from 'some-pkg';\nimport { a } from './a.mjs';\n",
      'scripts/a.mjs': "import { b } from './b.mjs';\nimport './c.mjs';\nexport const a = b;\n",
      'scripts/b.mjs': 'export const b = 1;\n',
      'scripts/c.mjs': 'export const c = 2;\n',
      // in the tree, imported by nothing: the walker reads imports, it does not sweep the directory
      'scripts/d.mjs': 'export const d = 3;\n',
    });
    try {
      expect(gateModuleClosure(dir)).toEqual(['scripts/a.mjs', 'scripts/b.mjs', 'scripts/c.mjs', 'scripts/gate.mjs']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('names the module it cannot read, instead of copying a tree that will not load', () => {
    const dir = tree({
      'scripts/gate.mjs': "import { gone } from './gone.mjs';\nexport const g = gone;\n",
    });
    try {
      expect(() => gateModuleClosure(dir)).toThrow(/scripts\/gone\.mjs is imported by the gate but is not in the tree/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('covers every module the real gate imports, including the one the hand-kept lists missed', () => {
    const closure = gateModuleClosure(realRoot);
    // gate-print-log.mjs is the module that went missing from three lists; esp32sim-lib.mjs is reached only through a second hop
    expect(closure).toContain('scripts/gate-print-log.mjs');
    expect(closure).toContain('scripts/esp32sim-lib.mjs');
    for (const rel of closure) expect(fs.existsSync(path.join(realRoot, rel)), rel).toBe(true);
    // and the closure is what gate.mjs imports, not what happens to sit in scripts/
    const direct = fs.readFileSync(path.join(realRoot, 'scripts/gate.mjs'), 'utf8');
    for (const match of direct.matchAll(/\bfrom\s*['"](\.[^'"]*)['"]/g)) expect(closure, match[1]).toContain(path.join('scripts', match[1]));
  });

  it('a temp root built from the copy runs the real gate, which leaves the printing log a verdict is re-read from', () => {
    const dir = tmp('gate-copy-');
    try {
      const copied = copyGateModules(realRoot, dir);
      expect(copied).toContain('scripts/gate-print-log.mjs');
      fs.mkdirSync(path.join(dir, 'desktop'), { recursive: true });
      fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(dir, 'desktop/esp32simRom.cjs'));
      // the stub takes PARTS from the real plan; only the steps are replaced, so a green here can only be about loading the modules
      fs.writeFileSync(path.join(dir, 'scripts/gate-plan.mjs'), `export { PARTS } from ${JSON.stringify(pathToFileURL(path.join(realRoot, 'scripts/gate-plan.mjs')).href)};\nexport const buildSteps = () => [['noop', process.execPath, ['-e', '0']]];\n`);
      // a real commit, because the gate names its printing log after the head sha: with no HEAD there is no log to look for
      const git = (...args: string[]) => {
        const g = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
        if (g.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${g.stderr}`);
        return g.stdout;
      };
      // commit.gpgsign=false: a developer's global config that signs commits fails here with "gpg failed to sign the data"
      git('init', '-q'); git('config', 'user.email', 'dev@localhost'); git('config', 'user.name', 'dev');
      fs.writeFileSync(path.join(dir, 'tracked.txt'), 'a source file\n');
      git('add', 'tracked.txt'); git('commit', '-q', '-m', 'base');
      const head = git('rev-parse', 'HEAD').trim();
      const r = spawnSync(process.execPath, ['scripts/gate.mjs', '--only=static'], { cwd: dir, encoding: 'utf8' });
      expect(r.stderr).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find module/);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('GATE PART PASSED: static');
      // The write path itself, from a run that really performed it: a source regex here stood in until 2026-12-14, and a
      // reviewer wrapped the call in `if (false)` and watched every case stay green.
      expect(r.stdout, 'the run says where it wrote').toContain(`gate: wrote .cache/gate/${head}/npm-run-gate.log`);
      const logPath = path.join(dir, '.cache/gate', head, 'npm-run-gate.log');
      expect(fs.existsSync(logPath), `the log is at .cache/gate/${head}/npm-run-gate.log`).toBe(true);
      const body = fs.readFileSync(logPath, 'utf8');
      expect(body, 'it names the sha it printed for').toContain(`sha ${head}`);
      expect(body, 'the part it ran').toContain('part static');
      expect(body, 'and the verdict line it printed').toContain('GATE PART PASSED: static');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
