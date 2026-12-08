// The gate refuses to start while a corpus dump is in the tree, and it has to see one wherever it sits: the package root, a
// subdirectory, tracked or untracked, and the run files that exist before the merge. A scan that read only the tracked list let an
// untracked dump in a subdirectory through with nothing at the root and nothing staged, which is the state a run leaves behind before
// `git add -A`. Each case here builds that state in a temp repo with a stub plan (one no-op step) and runs the real scripts/gate.mjs.
//
// Which cases distinguish which guard, measured by running this file against each version of scripts/gate.mjs: against develop
// (e4b1667d) three of the nine fail, the untracked subdirectory, the unreadable file and the run files; against a740a08b, the commit
// before the last three fixes, two fail, the unreadable file and the run files. The other six are guards against a future regression.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realRoot } from './helpers/repoFixture';
import { dumpDirOutside } from './helpers/dumpDir';

const DUMP = JSON.stringify({ schema: 1, cases: 3000, sha: 'x' }) + '\n';

// A temp package root the real gate can run in: the real gate.mjs and the modules it imports, and a stub plan whose only step is a
// no-op, so the guard's decision is the only thing the exit code can be about.
function makeRepo(): { dir: string; git: (...args: string[]) => void; run: () => { status: number | null; stdout: string; stderr: string } } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dump-guard-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const f of ['gate.mjs', 'gate-lock.mjs', 'gate-env.mjs', 'esp32sim-fixture.mjs', 'esp32sim-lib.mjs', 'wasm-limits.mjs']) fs.copyFileSync(path.join(realRoot, 'scripts', f), path.join(dir, 'scripts', f));
  fs.mkdirSync(path.join(dir, 'desktop')); fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(dir, 'desktop/esp32simRom.cjs'));
  fs.writeFileSync(path.join(dir, 'scripts/gate-plan.mjs'), `export { PARTS } from ${JSON.stringify(pathToFileURL(path.join(realRoot, 'scripts', 'gate-plan.mjs')).href)};\nexport const buildSteps = () => [['noop', process.execPath, ['-e', '0']]];\n`);
  const git = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  };
  git('init', '-q'); git('config', 'user.email', 'dev@localhost'); git('config', 'user.name', 'dev');
  fs.writeFileSync(path.join(dir, 'tracked.txt'), 'a source file\n');
  git('add', 'tracked.txt'); git('commit', '-q', '-m', 'base');
  return { dir, git, run: () => spawnSync(process.execPath, ['scripts/gate.mjs', '--only=static'], { cwd: dir, encoding: 'utf8' }) };
}

// The engine preflight: the gate has to say which engine is installed, stop when the tree is stale, and not claim a MATCH it has not
// checked. These cases run the real gate in a temp root with a stub plan, so the exit code can only be about the preflight.
const SHA = (c: string) => c.repeat(40);
const PIN = {
  name: 'esp32sim',
  repo: 'https://github.com/example/esp32sim.git',
  commit: SHA('a'),
  license: 'MIT',
  patches: [{ file: 'patches/0001.patch', sha256: 'b'.repeat(64) }],
  outputs: ['jit.mjs'],
  memoryMaxPages: 256,
};

/** A temp root with a pin and an install.json whose fields the test controls. */
function makeEngineRepo(opts: { pin?: string | null; installCommit?: string; installPatches?: string[] }): { dir: string; run: (only: string) => { status: number | null; stdout: string; stderr: string } } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-pin-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const f of ['gate.mjs', 'gate-lock.mjs', 'gate-env.mjs', 'esp32sim-fixture.mjs', 'esp32sim-lib.mjs', 'wasm-limits.mjs']) fs.copyFileSync(path.join(realRoot, 'scripts', f), path.join(dir, 'scripts', f));
  fs.writeFileSync(path.join(dir, 'scripts/gate-plan.mjs'), `export { PARTS } from ${JSON.stringify(pathToFileURL(path.join(realRoot, 'scripts', 'gate-plan.mjs')).href)};\nexport const buildSteps = () => [['noop', process.execPath, ['-e', '0']]];\n`);
  fs.mkdirSync(path.join(dir, 'desktop'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'desktop/esp32simRom.cjs'), '');
  fs.mkdirSync(path.join(dir, 'engines/esp32sim'), { recursive: true });
  const pinText = opts.pin === null ? null : opts.pin ?? JSON.stringify(PIN);
  if (pinText !== null) fs.writeFileSync(path.join(dir, 'engines/esp32sim/pin.json'), pinText);
  if (opts.installCommit) {
    const dest = path.join(dir, 'desktop/vendor/esp32sim');
    fs.mkdirSync(dest, { recursive: true });
    const jit = Buffer.from('// installed engine stand-in\n');
    fs.writeFileSync(path.join(dest, 'jit.mjs'), jit);
    fs.writeFileSync(path.join(dest, 'install.json'), JSON.stringify({
      name: 'esp32sim',
      commit: opts.installCommit,
      license: 'MIT',
      patchSha256: opts.installPatches ?? [PIN.patches[0].sha256],
      files: { 'jit.mjs': crypto.createHash('sha256').update(jit).digest('hex') },
    }, null, 2));
  }
  const run = (only: string) => spawnSync(process.execPath, ['scripts/gate.mjs', `--only=${only}`], { cwd: dir, encoding: 'utf8' });
  return { dir, run };
}

describe('the gate says which engine is installed, and stops on a stale one', () => {
  it('stops before any step when the installed engine is not the pin, and says it is the environment', () => {
    const { dir, run } = makeEngineRepo({ installCommit: SHA('c') });
    try {
      const r = run('unit-1');
      expect(r.status).toBe(3);
      expect(r.stderr).toMatch(/ENGINE ENVIRONMENT, NOT CODE/);
      expect(r.stderr).toMatch(/installed commit differs from the pin/);
      expect(r.stderr).toMatch(/npm run esp32sim:fetch/);
      // nothing ran: no step banner, and no part-passed line
      expect(r.stdout).not.toContain('=== gate:');
      expect(r.stdout).toContain('MISMATCH');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('runs when the install matches the pin, and only then says MATCH', () => {
    const { dir, run } = makeEngineRepo({ installCommit: SHA('a') });
    try {
      const r = run('static');
      expect(r.stdout).toContain('-> MATCH');
      expect(r.status).toBe(0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('treats an install whose patches differ as a mismatch, not a match on the commit alone', () => {
    const { dir, run } = makeEngineRepo({ installCommit: SHA('a'), installPatches: ['d'.repeat(64)] });
    try {
      const r = run('unit-1');
      expect(r.status).toBe(3);
      expect(r.stderr).toMatch(/installed patches differ from the pin/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('names an unreadable pin instead of calling it a tree with no pin', () => {
    const { dir, run } = makeEngineRepo({ pin: '{oops' });
    try {
      const r = run('unit-1');
      expect(r.status).toBe(3);
      expect(r.stdout).toContain('PIN UNREADABLE');
      expect(r.stdout).not.toContain('no engines/esp32sim/pin.json');
      expect(r.stderr).toMatch(/ENGINE ENVIRONMENT, NOT CODE/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('says nothing about the engine in a tree that has no pin at all', () => {
    const { dir, run } = makeEngineRepo({ pin: null });
    try {
      const r = run('static');
      expect(r.stdout).toContain('NOT CHECKED');
      expect(r.stderr).toBe('');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('still runs static under a mismatch, and says the engine environment is wrong', () => {
    const { dir, run } = makeEngineRepo({ installCommit: SHA('c') });
    try {
      const r = run('static');
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/static passed, but the engine environment is wrong/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('the gate refuses a corpus dump anywhere in the tree, tracked or untracked', () => {
  it('an untracked dump in a subdirectory stops the gate and is named', () => {
    const { dir, run } = makeRepo();
    try {
      fs.mkdirSync(path.join(dir, 'docs/dumps'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/dumps/x.json'), DUMP);
      // the state that got past the old scan: nothing at the root, nothing staged, the dump untracked in a subdirectory
      const status = spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout;
      expect(status).toContain('docs/'); expect(status).not.toMatch(/^[AM] /m);
      expect(fs.readdirSync(dir).filter((n) => n.endsWith('.json'))).toEqual([]);
      const r = run();
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('docs/dumps/x.json');
      expect(r.stderr).toMatch(/is a corpus dump/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('an untracked dump at the package root stops the gate', () => {
    const { dir, run } = makeRepo();
    try {
      fs.writeFileSync(path.join(dir, 'dump.json'), DUMP);
      const r = run();
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('dump.json');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('a dump staged in a subdirectory stops the gate', () => {
    const { dir, git, run } = makeRepo();
    try {
      fs.mkdirSync(path.join(dir, 'docs/dumps'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/dumps/x.json'), DUMP);
      git('add', 'docs/dumps/x.json');
      const r = run();
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('docs/dumps/x.json');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('a committed dump in a subdirectory stops the gate', () => {
    const { dir, git, run } = makeRepo();
    try {
      fs.mkdirSync(path.join(dir, 'docs/dumps'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/dumps/x.json'), DUMP);
      git('add', 'docs/dumps/x.json'); git('commit', '-q', '-m', 'dump');
      const r = run();
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('docs/dumps/x.json');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('a clean tree runs the part, and a dump-shaped file that is not a dump does not stop it', () => {
    const { dir, run } = makeRepo();
    try {
      fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs/notes.json'), '{"schema": 1, "cases": 3000}\n'); // no sha and no dirty: not a run record
      const r = run();
      expect(r.stderr).toBe('');
      expect(r.stdout).toContain('GATE PART PASSED: static');
      expect(r.status).toBe(0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('a file the scan cannot open is named in the summary instead of passing quietly', () => {
    const { dir, run } = makeRepo();
    try {
      fs.writeFileSync(path.join(dir, 'locked.json'), DUMP);
      fs.chmodSync(path.join(dir, 'locked.json'), 0o000);
      const r = run();
      expect(r.status).toBe(0); // the gate runs; the point is that it says so
      expect(r.stdout).toContain('could not read one file');
      expect(r.stdout).toContain('locked.json');
      expect(r.stdout).toMatch(/^NOTE {2}the dump scan could not read/m);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('the run files that exist before the merge are recognised, not just the merged dump', () => {
    for (const [name, body] of [['run.json', JSON.stringify({ sha: 'x', dirty: false }) + '\n'], ['worker-0.jsonl', JSON.stringify({ file: 'a.test.ts', test: 't', out: [], notices: [] }) + '\n']]) {
      const { dir, run } = makeRepo();
      try {
        fs.mkdirSync(path.join(dir, 'docs/dumps'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'docs/dumps', name), body);
        const r = run();
        expect(r.status, name).toBe(2);
        expect(r.stderr, name).toContain(`docs/dumps/${name}`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });
});

describe('the dump directory has to be outside the repository', () => {
  it('refuses a path that reaches inside the root through a symlink, and allows one that points outside', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dumpdir-'));
    try {
      const checkout = path.join(base, 'checkout'); fs.mkdirSync(checkout);
      const alias = path.join(base, 'alias'); fs.symlinkSync(checkout, alias);
      const outside = path.join(base, 'outside'); fs.mkdirSync(outside);
      const outAlias = path.join(base, 'out-alias'); fs.symlinkSync(outside, outAlias);
      // through the alias, both the checkout itself and a directory the run would create inside it
      expect(() => dumpDirOutside(checkout, alias)).toThrow(/resolves inside the repository/);
      expect(() => dumpDirOutside(checkout, path.join(alias, 'docs/dumps'))).toThrow(/resolves inside the repository/);
      // the reverse: a directory inside the tree reached by its real path is still refused when the root is given through the alias
      expect(() => dumpDirOutside(alias, path.join(checkout, 'docs'))).toThrow(/resolves inside the repository/);
      // a symlink that points outside is outside
      expect(dumpDirOutside(checkout, path.join(outAlias, 'dumps'))).toBe(path.join(outAlias, 'dumps'));
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });

  it('refuses a directory inside the root, the root itself, and a sibling that only shares a prefix', () => {
    const root = '/work/repo';
    expect(() => dumpDirOutside(root, '/work/repo/.cache/d')).toThrow(/resolves inside the repository: \/work\/repo\/\.cache\/d is under \/work\/repo/);
    expect(() => dumpDirOutside(root, root)).toThrow(/resolves inside the repository/);
    expect(dumpDirOutside(root, '/work/repo/../repo-dumps')).toBe('/work/repo-dumps'); // a .. that lands outside is outside
    expect(dumpDirOutside(root, '/work/repo-dumps')).toBe('/work/repo-dumps');
    expect(dumpDirOutside(root, '/tmp/dump-a')).toBe('/tmp/dump-a');
  });
});

describe('a path the guard cannot resolve is refused, not compared as a string', () => {
  it('refuses a symlink loop and a regular file used as a directory, but still walks up past a missing step', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dumpdir-err-'));
    try {
      const checkout = path.join(base, 'checkout'); fs.mkdirSync(checkout);
      const loop = path.join(base, 'loop'); fs.symlinkSync(loop, loop); // ELOOP
      const file = path.join(base, 'afile'); fs.writeFileSync(file, 'x'); // ENOTDIR below it
      expect(() => dumpDirOutside(checkout, path.join(loop, 'dumps'))).toThrow(/cannot be checked.*ELOOP/);
      expect(() => dumpDirOutside(checkout, path.join(file, 'dumps'))).toThrow(/cannot be checked.*ENOTDIR/);
      // ENOENT is the normal case: a directory that does not exist yet is judged through its nearest existing ancestor
      expect(dumpDirOutside(checkout, path.join(base, 'not-yet', 'deeper'))).toBe(path.join(base, 'not-yet', 'deeper'));
      expect(() => dumpDirOutside(checkout, path.join(checkout, 'not-yet', 'deeper'))).toThrow(/resolves inside the repository/);
      // the root side is held to the same rule
      expect(() => dumpDirOutside(path.join(loop, 'repo'), '/tmp/dump-a')).toThrow(/cannot be checked.*ELOOP/);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });

  it('refuses a path below an unreadable parent (EACCES), or resolves through it where the OS does not enforce the mode', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dumpdir-acc-'));
    const locked = path.join(base, 'locked');
    const readable = () => { try { fs.readdirSync(locked); return true; } catch { return false; } };
    try {
      const checkout = path.join(base, 'checkout'); fs.mkdirSync(checkout);
      fs.mkdirSync(path.join(locked, 'inner'), { recursive: true });
      fs.chmodSync(locked, 0o000);
      // root and Windows do not enforce 0o000, so a probe decides which of the two true behaviours this machine has, rather than the
      // test not running: an unreadable parent is refused, and a parent the process can still read is resolved through as usual.
      const target = path.join(locked, 'inner', 'dumps');
      if (readable()) expect(dumpDirOutside(checkout, target).endsWith(path.join('locked', 'inner', 'dumps'))).toBe(true);
      else expect(() => dumpDirOutside(checkout, target)).toThrow(/cannot be checked.*EACCES/);
    } finally { fs.chmodSync(locked, 0o700); fs.rmSync(base, { recursive: true, force: true }); }
  });
});
