// @vitest-environment node
// What a part's records are called, and the one command that reads them back.
//
// Until 2026-12-14 run 1 was named <part>.log and only later runs carried a run number. In a directory holding two attempts the
// bare name was therefore the OLDER run: .cache/gate/5577ec8a/static.log was attempt 1 while the verdict was in static.run2.log.
// Naming every run fixed that and opened the mirror defect: nextRun asked for static.run1.log, found nothing, and handed out
// run 1 - a number the old bare names already occupied. The new run was then shadowed behind the old run 2, the checker took the
// highest run on disk, and a fresh red printed above a green verdict. The reviewer built that directory from the 5577ec8a logs,
// added a failing run 1, and read rc=0 off a red gate.
//
// So the cases here are end to end: a real gate-all run in a temp root, then the real check-gate-log.mjs over what it wrote. The
// part commands are stubs (package.json scripts), which is the only thing stubbed; the run numbering, the logs, the stamps, the
// summary and the verdict are the real code.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realRoot } from './helpers/repoFixture';
import { copyGateModules, gateModuleClosure } from './helpers/gateModules';

const load = async () => (await import(pathToFileURL(path.join(realRoot, 'scripts/gate-run-names.mjs')).href)) as any;

type Root = { dir: string; head: string; git: (...args: string[]) => string; gate: (env?: Record<string, string>) => { status: number | null; stdout: string; stderr: string }; check: () => { status: number | null; stdout: string; stderr: string } };

/** A temp package root gate-all can really run in: its own scripts, four stub part commands, one commit, .cache ignored. */
function makeRoot(): Root {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-names-'));
  copyGateModules(realRoot, dir, 'scripts/gate-all.mjs');
  // the checker is a second entry point, not an import of the driver
  copyGateModules(realRoot, dir, 'scripts/check-gate-log.mjs');
  // gate-all takes the part list from the real plan; the steps are the package.json scripts below
  fs.writeFileSync(path.join(dir, 'scripts/gate-plan.mjs'), `export const PARTS = ['static', 'unit-1', 'unit-2', 'engine'];\nexport const buildSteps = () => [];\n`);
  const stub = 'node -e "process.exit(process.env.GATE_STUB_FAIL ? 1 : 0)"';
  fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({
    name: 'gate-names-fixture', version: '0.0.0', private: true,
    scripts: { 'gate:static': stub, 'gate:unit-1': stub, 'gate:unit-2': stub, 'gate:engine': stub },
  }, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.cache/\n');
  // gate-all's preflight demands node, npm, git AND cargo before any part runs. The parts are stubbed, so cargo is stubbed too:
  // without this a developer who has never installed Rust gets a red suite for a reason that has nothing to do with their change.
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'bin/cargo'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const git = (...args: string[]) => {
    // commit.gpgsign=false, because a developer's global config that signs commits fails here with "gpg failed to sign the data"
    const g = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
    if (g.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${g.stderr}`);
    return g.stdout;
  };
  git('init', '-q'); git('config', 'user.email', 'dev@localhost'); git('config', 'user.name', 'dev');
  git('add', '.'); git('commit', '-q', '-m', 'base');
  const head = git('rev-parse', 'HEAD').trim();
  return {
    dir,
    head,
    git,
    // the sha is read at call time, so a case that commits and re-runs gates the new commit rather than the first one
    gate: (env = {}) => spawnSync(process.execPath, ['scripts/gate-all.mjs', '--sha', git('rev-parse', 'HEAD').trim()], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH ?? ''}`, ...env } }),
    check: () => spawnSync(process.execPath, ['scripts/check-gate-log.mjs', head.slice(0, 12)], { cwd: dir, encoding: 'utf8' }),
  };
}

describe("the names a part's records are given", () => {
  it('run 1 says it is run 1, because a bare name is the older run in a directory holding two attempts', async () => {
    const { logName, stampName } = await load();
    expect(logName('static', 1)).toBe('static.run1.log');
    expect(stampName('static', 1)).toBe('static.stamp.run1.json');
    expect(logName('static', 1), 'never the bare name that made attempt 1 look like the verdict').not.toBe('static.log');
  });

  it('every run names its run, for every part', async () => {
    const { logName, stampName } = await load();
    for (const part of ['static', 'unit-1', 'unit-2', 'engine']) {
      for (const run of [1, 2, 3]) {
        expect(logName(part, run), `${part} run ${run}`).toMatch(new RegExp(`^${part}\\.run${run}\\.log$`));
        expect(stampName(part, run), `${part} run ${run}`).toMatch(new RegExp(`^${part}\\.stamp\\.run${run}\\.json$`));
      }
    }
  });

  it('never hands out a run number the old bare names already occupy', async () => {
    const { nextRun } = await load();
    const occupied = new Set(['static.log', 'static.stamp.json', 'static.run2.log', 'static.stamp.run2.json']);
    expect(nextRun('static', (f: string) => occupied.has(f))).toEqual({ run: 3, logName: 'static.run3.log', stampName: 'static.stamp.run3.json' });
    // and a part with nothing on disk still starts at run 1
    expect(nextRun('unit-1', (f: string) => occupied.has(f))).toEqual({ run: 1, logName: 'unit-1.run1.log', stampName: 'unit-1.stamp.run1.json' });
  });
});

describe('a real gate-all run, and the checker that reads what it wrote', () => {
  it('writes run 1 for every part, and the checker calls the directory a green four-part gate', () => {
    const root = makeRoot();
    try {
      const r = root.gate();
      expect(r.stderr, 'no preflight refusal').not.toMatch(/REFUSING/);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const dir = path.join(root.dir, '.cache/gate', root.head);
      for (const part of ['static', 'unit-1', 'unit-2', 'engine']) {
        expect(fs.existsSync(path.join(dir, `${part}.run1.log`)), `${part}.run1.log`).toBe(true);
        expect(fs.existsSync(path.join(dir, `${part}.log`)), `${part}.log must not exist: a bare name is the older run`).toBe(false);
      }
      const c = root.check();
      expect(c.status, c.stdout + c.stderr).toBe(0);
      expect(c.stdout).toMatch(/has a green four-part gate/);
    } finally { fs.rmSync(root.dir, { recursive: true, force: true }); }
  });

  it('names a bare log that nothing stamps, even when a named stamp of the same number sits beside it', () => {
    // The reviewer's directory: a pre-2026-12-14 static.log with no static.stamp.json, next to a new static.stamp.run1.json.
    // Mapping the bare name to run 1 and then accepting the named stamp silenced the warning, which is how the shadowing went
    // unnoticed this morning.
    const root = makeRoot();
    try {
      expect(root.gate().status).toBe(0);
      const dir = path.join(root.dir, '.cache/gate', root.head);
      fs.copyFileSync(path.join(dir, 'static.run1.log'), path.join(dir, 'static.log'));
      const c = root.check();
      expect(c.stderr, c.stdout + c.stderr).toMatch(/WARNING 1 log\(s\)/);
      expect(c.stderr).toMatch(/static\.log \(no static\.stamp\.json\)/);
    } finally { fs.rmSync(root.dir, { recursive: true, force: true }); }
  });

  it('the driver sha covers the modules the driver loads, not only its own file', () => {
    // A summary's driver sha is the provenance number a pack quotes. Hashing gate-all.mjs alone left a change to
    // gate-run-names.mjs, gate-plan.mjs or gate-print-log.mjs invisible, so the sha could not pin the code that ran.
    const root = makeRoot();
    try {
      expect(root.gate().status).toBe(0);
      const dir = path.join(root.dir, '.cache/gate', root.head);
      const first = JSON.parse(fs.readFileSync(path.join(dir, 'static.stamp.run1.json'), 'utf8'));
      expect(first.driver_sha256, 'a sha256').toMatch(/^[0-9a-f]{64}$/);
      // The set, not only that one imported module counts: the sha has to cover the modules that ran, and the summary has to
      // name them. Filtering the digest down to the entry file plus one module used to leave this suite green.
      const closure = gateModuleClosure(root.dir, 'scripts/gate-all.mjs');
      const summary1 = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
      expect(summary1.driver_files, 'the summary names exactly the modules the driver loads').toEqual(closure);
      expect(closure.length, 'and that is more than the entry file').toBeGreaterThan(1);
      expect(closure).toEqual(expect.arrayContaining(['scripts/gate-all.mjs', 'scripts/gate-modules.mjs', 'scripts/gate-plan.mjs', 'scripts/gate-run-names.mjs']));
      // one comment appended to a module the driver imports, committed, and nothing else changed
      fs.appendFileSync(path.join(root.dir, 'scripts/gate-run-names.mjs'), '\n// touched by the driver-sha case\n');
      root.git('add', 'scripts/gate-run-names.mjs');
      root.git('commit', '-q', '-m', 'touch an imported module');
      expect(root.gate().status).toBe(0);
      const next = path.join(root.dir, '.cache/gate', root.git('rev-parse', 'HEAD').trim());
      const second = JSON.parse(fs.readFileSync(path.join(next, 'static.stamp.run1.json'), 'utf8'));
      expect(second.sha, 'a different commit').not.toBe(first.sha);
      expect(second.driver_sha256, 'a change to an imported module must change the driver sha').not.toBe(first.driver_sha256);
      const summary2 = JSON.parse(fs.readFileSync(path.join(next, 'summary.json'), 'utf8'));
      expect(summary2.driver_files, 'the set is the same set, and the sha moved because a member changed').toEqual(summary1.driver_files);
    } finally { fs.rmSync(root.dir, { recursive: true, force: true }); }
  });

  it('says a printing run is a printing run, rather than "no gate summary"', async () => {
    const root = makeRoot();
    try {
      const { writePrintLog } = (await import(pathToFileURL(path.join(realRoot, 'scripts/gate-print-log.mjs')).href)) as any;
      writePrintLog(root.dir, root.head, { only: undefined, lines: ['PASS  static (1.0s)', 'GATE PASSED'] });
      const c = root.check();
      expect(c.status, 'a printing run is not a gate').toBe(1);
      expect(c.stderr).toMatch(/has a printing run only/);
      expect(c.stderr).toMatch(/not a per-part gate/);
      expect(c.stderr).not.toMatch(/no gate summary/);
    } finally { fs.rmSync(root.dir, { recursive: true, force: true }); }
  });

  it('a re-run into a directory whose bare names are run 1 lands at run 3, so a fresh red is not hidden behind the old green', () => {
    const root = makeRoot();
    try {
      expect(root.gate().status).toBe(0);
      const dir = path.join(root.dir, '.cache/gate', root.head);
      // the directory a reader finds before today: bare names for run 1, a numbered run 2, both green
      for (const [from, to, run] of [['static.run1.log', 'static.log', 1], ['static.run1.log', 'static.run2.log', 2]] as const) {
        fs.copyFileSync(path.join(dir, from), path.join(dir, to));
        const stamp = JSON.parse(fs.readFileSync(path.join(dir, 'static.stamp.run1.json'), 'utf8'));
        fs.writeFileSync(path.join(dir, to.replace(/\.log$/, '.stamp.json')), `${JSON.stringify({ ...stamp, run, log: to }, null, 2)}\n`);
      }
      const red = root.gate({ GATE_STUB_FAIL: '1' });
      expect(red.status, 'a red gate exits 1').toBe(1);
      expect(fs.existsSync(path.join(dir, 'static.run3.log')), 'the new run is run 3, not a second run 1').toBe(true);
      const c = root.check();
      expect(c.status, c.stdout + c.stderr).toBe(1);
      expect(c.stdout + c.stderr).toMatch(/static's latest run \(run 3\) is rc=1/);
    } finally { fs.rmSync(root.dir, { recursive: true, force: true }); }
  });
});
