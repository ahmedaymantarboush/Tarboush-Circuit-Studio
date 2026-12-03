import { describe, expect, it } from 'vitest';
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
  it('an unknown part is refused with exit code 2 and runs nothing', () => {
    const r = spawnSync(process.execPath, ['scripts/gate.mjs', '--only=bogus'], { cwd: realRoot, encoding: 'utf8' });
    expect(r.status).toBe(2); expect(r.stderr).toMatch(/unknown gate part/i); expect(r.stdout).not.toContain('=== gate:');
  });
  describe('the engine script checks that tests ran, not only cargo\'s exit code', () => {
    const engineDir = process.env.ESP32SIM_DIR || path.join(realRoot, '.cache/esp32sim-src');
    const have = fs.existsSync(path.join(engineDir, '.git'));
    const shim = (body: string) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cargo-shim-'));
      fs.writeFileSync(path.join(dir, 'cargo'), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo cargo 1.0.0; exit 0; fi\n${body}\n`, { mode: 0o755 });
      return dir;
    };
    const runWith = (dir: string) => spawnSync(process.execPath, ['scripts/engine-cargo-test.mjs', 'esp32c3'], { cwd: realRoot, encoding: 'utf8', env: { ...process.env, ESP32SIM_DIR: engineDir, PATH: `${dir}${path.delimiter}${process.env.PATH}` } });
    const t = it.skipIf(!have && !process.env.ESP32SIM_REQUIRED);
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
    t('a count below the floor fails and a reported failure fails', () => {
      let dir = shim('echo "test result: ok. 3 passed; 0 failed; 0 ignored"'); let r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1); expect(r.stderr).toMatch(/below the floor/);
      dir = shim('echo "test result: FAILED. 100 passed; 1 failed; 0 ignored"'); r = runWith(dir); fs.rmSync(dir, { recursive: true, force: true });
      expect(r.status).toBe(1);
    });
  });
});
