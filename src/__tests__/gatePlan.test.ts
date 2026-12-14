import { describe, expect, it } from 'vitest';
import { itEngine } from './helpers/engineRequired';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realRoot } from './helpers/repoFixture';

const load = () => import(/* @vite-ignore */ pathToFileURL(path.join(realRoot, 'scripts/gate-plan.mjs')).href) as Promise<{ PARTS: string[]; buildSteps: (o?: { fast?: boolean; only?: string }) => Array<[string, string, string[]]> }>;
const names = (s: Array<[string, string, string[]]>) => s.map((x) => x[0]);

describe('gate plan: the full gate and its parts', () => {
  it('the full gate keeps the same steps in the same order as before', async () => {
    const { buildSteps } = await load();
    expect(names(buildSteps())).toEqual(['typecheck', 'lint', 'ledgers', 'known-gaps self-test', 'parts', 'unit tests', 'engine tests: esp-periph', 'engine tests: esp32s3', 'engine tests: esp32c3', 'engine tests: esp32', 'golden circuits', 'build']);
    expect(names(buildSteps({ fast: true }))).toEqual(['typecheck', 'lint', 'ledgers', 'known-gaps self-test', 'parts', 'unit tests', 'engine tests: esp-periph', 'engine tests: esp32s3', 'engine tests: esp32c3', 'engine tests: esp32', 'golden circuits']);
  });
  it('the parts are static, unit-1, unit-2 and engine', async () => {
    const { PARTS } = await load(); expect(PARTS).toEqual(['static', 'unit-1', 'unit-2', 'engine']);
  });
  it('static holds every non-unit step; the two unit parts shard the unit tests 1/2 and 2/2 with the same excludes', async () => {
    const { buildSteps } = await load();
    expect(names(buildSteps({ only: 'static' }))).toEqual(['typecheck', 'lint', 'ledgers', 'known-gaps self-test', 'parts', 'golden circuits', 'build']);
    const u1 = buildSteps({ only: 'unit-1' }); const u2 = buildSteps({ only: 'unit-2' }); const full = buildSteps().find((s) => s[0] === 'unit tests')!;
    expect(u1).toHaveLength(1); expect(u2).toHaveLength(1);
    const strip = (a: string[]) => a.filter((x) => !x.startsWith('--shard'));
    expect(strip(u1[0][2])).toEqual(full[2]); expect(strip(u2[0][2])).toEqual(full[2]);
    expect(u1[0][2]).toContain('--shard=1/2'); expect(u2[0][2]).toContain('--shard=2/2');
  });
  it('every step of the full gate is covered by exactly one part', async () => {
    const { buildSteps, PARTS } = await load();
    const covered = PARTS.flatMap((p) => names(buildSteps({ only: p })).map((n) => (n.startsWith('unit tests') ? 'unit tests' : n)));
    const full = names(buildSteps());
    expect([...new Set(covered)].sort()).toEqual([...full].sort());
    expect(covered.filter((n) => n !== 'unit tests').length + 1).toBe(full.length);
  });
  it('the engine part runs each crate as its own step, so one failing crate is named and the others still run', async () => {
    const { buildSteps } = await load();
    const steps = buildSteps({ only: 'engine' });
    expect(names(steps)).toEqual(['engine tests: esp-periph', 'engine tests: esp32s3', 'engine tests: esp32c3', 'engine tests: esp32']);
    for (const s of steps) expect(s[2].slice(-1)).toEqual([s[0].replace('engine tests: ', '')]);
  });
  it('the engine script fails hard, never skips, when cargo is missing or the crate is unknown', () => {
    const run = (args: string[], env: NodeJS.ProcessEnv) => spawnSync(process.execPath, ['scripts/engine-cargo-test.mjs', ...args], { cwd: realRoot, encoding: 'utf8', env });
    const noCargo = run(['esp32c3'], { ...process.env, PATH: '', ESP32SIM_DIR: realRoot });
    expect(noCargo.status).toBe(1);
    const bogus = run(['nope'], { ...process.env });
    expect(bogus.status).toBe(1); expect(bogus.stderr).toMatch(/usage/);
  });
  it('a missing cargo is reported as a PATH problem, and names ~/.cargo/bin when it is installed there (the false red the gate hit)', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cargo-home-'));
    try {
      const run = (h: string) => spawnSync(process.execPath, ['scripts/engine-cargo-test.mjs', 'esp32c3'], { cwd: realRoot, encoding: 'utf8', env: { ...process.env, PATH: '', HOME: h, ESP32SIM_DIR: realRoot } });
      const absent = run(home);
      expect(absent.status).toBe(1); expect(absent.stderr).toMatch(/PATH/); expect(absent.stderr).not.toMatch(/found in/);
      fs.mkdirSync(path.join(home, '.cargo/bin'), { recursive: true }); fs.writeFileSync(path.join(home, '.cargo/bin/cargo'), '#!/bin/sh\n', { mode: 0o755 });
      const there = run(home);
      expect(there.status).toBe(1); expect(there.stderr).toMatch(/PATH/); expect(there.stderr).toContain(path.join(home, '.cargo/bin')); expect(there.stderr).toMatch(/export PATH=/);
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  });
  it('an unknown part is refused with exit code 2 and runs nothing', () => {
    const r = spawnSync(process.execPath, ['scripts/gate.mjs', '--only=bogus'], { cwd: realRoot, encoding: 'utf8' });
    expect(r.status).toBe(2); expect(r.stderr).toMatch(/unknown gate part/i); expect(r.stdout).not.toContain('=== gate:');
  });
  describe('the engine script checks that tests ran, not only cargo\'s exit code', () => {
    // a real git checkout: the cargo shim runs inside one, and under the gate ESP32SIM_DIR is the fixture directory, which is symlinks
    const engineDir = [process.env.ESP32SIM_DIR, path.join(realRoot, '.cache/esp32sim-src')].find((d) => !!d && fs.existsSync(path.join(d, '.git'))) ?? path.join(realRoot, '.cache/esp32sim-src');
    const have = fs.existsSync(path.join(engineDir, '.git'));
    const shim = (body: string) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cargo-shim-'));
      fs.writeFileSync(path.join(dir, 'cargo'), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo cargo 1.0.0; exit 0; fi\n${body}\n`, { mode: 0o755 });
      return dir;
    };
    const runWith = (dir: string) => spawnSync(process.execPath, ['scripts/engine-cargo-test.mjs', 'esp32c3'], { cwd: realRoot, encoding: 'utf8', env: { ...process.env, ESP32SIM_DIR: engineDir, PATH: `${dir}${path.delimiter}${process.env.PATH}` } });
    const t = itEngine('gatePlan (engine checkout for the cargo shim)', have, `the engine checkout at ${engineDir}`, 'Run: npm run esp32sim:fetch, or set ESP32SIM_DIR');
    t('a cargo that prints nothing and exits 0 fails', () => {
      const dir = shim('exit 0'); const r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1); expect(r.stderr).toMatch(/no "test result" line/);
    });
    t('a cargo that reports zero tests and exits 0 fails', () => {
      const dir = shim('echo "test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out"'); const r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1); expect(r.stderr).toMatch(/zero tests passed/);
    });
    t('a plausible count with a canary test missing fails and names the missing test', () => {
      const dir = shim('echo "test some::other_test ... ok"; echo "test result: ok. 104 passed; 0 failed; 0 ignored"'); const r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1); expect(r.stderr).toMatch(/canary test\(s\) did not run and pass: bus::tests::fetch_ahead_is_fetch_without_its_fault_records/);
    });
    t('canaries present and a plausible total, but only one test binary reported, fails on the minimum result lines', () => {
      const dir = shim('echo "test bus::tests::fetch_ahead_is_fetch_without_its_fault_records ... ok"; echo "test reads_crossing_buffer_boundary_are_unmapped ... ok"; echo "test result: ok. 104 passed; 0 failed; 0 ignored"'); const r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1); expect(r.stderr).toMatch(/printed 1 "test result" line\(s\), below the minimum of 14/);
    });
    // the same script in a temp copy of the repo with an edited canaries file (the real tree is never written)
    const withSpec = (edit: (crates: Record<string, Record<string, unknown>>) => void) => {
      const repoCopy = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-gate-copy-'));
      fs.mkdirSync(path.join(repoCopy, 'scripts')); fs.cpSync(path.join(realRoot, 'engines/esp32sim'), path.join(repoCopy, 'engines/esp32sim'), { recursive: true });
      fs.mkdirSync(path.join(repoCopy, 'desktop')); fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(repoCopy, 'desktop/esp32simRom.cjs'));
      for (const f of ['engine-cargo-test.mjs', 'esp32sim-lib.mjs', 'gate-plan.mjs', 'wasm-limits.mjs']) fs.copyFileSync(path.join(realRoot, 'scripts', f), path.join(repoCopy, 'scripts', f));
      const cf = path.join(repoCopy, 'engines/esp32sim/gate-canaries.json'); const j = JSON.parse(fs.readFileSync(cf, 'utf8')); edit(j.crates); fs.writeFileSync(cf, JSON.stringify(j));
      const dir = shim('echo "test result: ok. 500 passed; 0 failed; 0 ignored"');
      const r = spawnSync(process.execPath, [path.join(repoCopy, 'scripts/engine-cargo-test.mjs'), 'esp32c3'], { cwd: repoCopy, encoding: 'utf8', env: { ...process.env, ESP32SIM_DIR: engineDir, PATH: `${dir}${path.delimiter}${process.env.PATH}` } });
      fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(repoCopy, { recursive: true, force: true }); return r;
    };
    t('the patched checkout lives under the repo .cache, is reused only when private and unchanged, and is rebuilt otherwise', () => {
      const repoCopy = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-gate-copy-'));
      const dir = shim('exit 0');
      try {
        fs.mkdirSync(path.join(repoCopy, 'scripts')); fs.cpSync(path.join(realRoot, 'engines/esp32sim'), path.join(repoCopy, 'engines/esp32sim'), { recursive: true });
        fs.mkdirSync(path.join(repoCopy, 'desktop')); fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(repoCopy, 'desktop/esp32simRom.cjs'));
        for (const f of ['engine-cargo-test.mjs', 'esp32sim-lib.mjs', 'gate-plan.mjs', 'wasm-limits.mjs']) fs.copyFileSync(path.join(realRoot, 'scripts', f), path.join(repoCopy, 'scripts', f));
        const run = () => spawnSync(process.execPath, [path.join(repoCopy, 'scripts/engine-cargo-test.mjs'), 'esp32c3'], { cwd: repoCopy, encoding: 'utf8', env: { ...process.env, ESP32SIM_DIR: engineDir, PATH: `${dir}${path.delimiter}${process.env.PATH}` } }).stdout;
        const base = path.join(repoCopy, '.cache/engine-test-checkouts');
        expect(run()).toContain('checkout rebuilt');
        const wts = fs.readdirSync(base).filter((n) => !n.endsWith('.state')); expect(wts).toHaveLength(1);
        const wt = path.join(base, wts[0]);
        expect(run()).toContain('checkout reused');
        fs.chmodSync(wt, 0o777); expect(run()).toContain('checkout rebuilt'); // writable by others: not trusted
        expect(run()).toContain('checkout reused');
        const tracked = spawnSync('git', ['ls-files', 'Cargo.toml'], { cwd: wt, encoding: 'utf8' }).stdout.trim() || 'Cargo.toml';
        fs.appendFileSync(path.join(wt, tracked), '\n# tampered\n'); expect(run()).toContain('checkout rebuilt'); // contents differ from the recorded state
        expect(run()).toContain('checkout reused');
        fs.chmodSync(base, 0o777); const bad = spawnSync(process.execPath, [path.join(repoCopy, 'scripts/engine-cargo-test.mjs'), 'esp32c3'], { cwd: repoCopy, encoding: 'utf8', env: { ...process.env, ESP32SIM_DIR: engineDir, PATH: `${dir}${path.delimiter}${process.env.PATH}` } });
        expect(bad.status).toBe(1); expect(bad.stderr).toMatch(/not owned by this user or is writable by others/);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(repoCopy, { recursive: true, force: true });
        spawnSync('git', ['worktree', 'prune'], { cwd: engineDir });
      }
    });
    t('a missing or null floor fails instead of passing', () => {
      for (const edit of [(c: Record<string, Record<string, unknown>>) => { delete c.esp32c3.floor; }, (c: Record<string, Record<string, unknown>>) => { c.esp32c3.floor = null; }]) {
        const r = withSpec(edit); expect(r.status).toBe(1); expect(r.stderr).toMatch(/floor .* must be an integer/);
      }
    });
    t('an empty, short or non-string canaries list fails instead of passing', () => {
      for (const list of [[], ['only_one'], ['a', '']]) {
        const r = withSpec((c) => { c.esp32c3.canaries = list; }); expect(r.status).toBe(1); expect(r.stderr).toMatch(/canaries .* at least 2 non-empty/);
      }
    });
    t('a count below the floor fails and a reported failure fails', () => {
      let dir = shim('echo "test result: ok. 3 passed; 0 failed; 0 ignored"'); let r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1); expect(r.stderr).toMatch(/below the floor/);
      dir = shim('echo "test result: FAILED. 100 passed; 1 failed; 0 ignored"'); r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1);
    });
  });
  it('a passing part prints the parts the plan really has (gate.mjs is run, with a stub plan that has one no-op step)', async () => {
    const { PARTS } = await load();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-print-'));
    try {
      fs.mkdirSync(path.join(dir, 'scripts'));
      // The list follows gate.mjs's own imports: a new one has to be added here or this case fails with a module that will not load.
      for (const f of ['gate.mjs', 'gate-lock.mjs', 'gate-env.mjs', 'esp32sim-fixture.mjs', 'esp32sim-lib.mjs', 'wasm-limits.mjs', 'gate-print-log.mjs']) fs.copyFileSync(path.join(realRoot, 'scripts', f), path.join(dir, 'scripts', f));
      fs.mkdirSync(path.join(dir, 'desktop')); fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(dir, 'desktop/esp32simRom.cjs'));
      // the stub takes PARTS from the real plan, so the printed list must follow the real plan; only the steps are replaced
      fs.writeFileSync(path.join(dir, 'scripts/gate-plan.mjs'), `export { PARTS } from ${JSON.stringify(pathToFileURL(path.join(realRoot, 'scripts/gate-plan.mjs')).href)};\nexport const buildSteps = () => [['noop', process.execPath, ['-e', '0']]];\n`);
      const r = spawnSync(process.execPath, ['scripts/gate.mjs', `--only=${PARTS[0]}`], { cwd: dir, encoding: 'utf8' });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain(`GATE PART PASSED: ${PARTS[0]}`);
      expect(r.stdout).toContain(`run every part, ${PARTS.join(', ')}, or npm run gate`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  it('no file describes the gate as having three parts, in any obvious spelling; the docs and package.json carry every part', async () => {
    const { PARTS } = await load();
    const threeParts = /\b(three|3)\s+(gate\s+)?(parts|pieces|stages|shards of the gate)\b|\b(three|3)\s+of\s+the\s+(gate\s+)?parts\b/i;
    for (const f of ['scripts/gate.mjs', 'scripts/gate-plan.mjs', 'docs/LOCAL-CI.md']) expect(fs.readFileSync(path.join(realRoot, f), 'utf8'), f).not.toMatch(threeParts);
    const docs = fs.readFileSync(path.join(realRoot, 'docs/LOCAL-CI.md'), 'utf8');
    for (const p of PARTS) expect(docs, `LOCAL-CI.md lists npm run gate:${p}`).toContain(`npm run gate:${p}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(realRoot, 'package.json'), 'utf8'));
    for (const p of PARTS) expect(pkg.scripts[`gate:${p}`], `package.json has gate:${p}`).toBeTruthy();
  });
});
