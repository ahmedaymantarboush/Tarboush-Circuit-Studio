// @vitest-environment node
// The gate builds the engine fixture the engine-required tests read through ESP32SIM_DIR out of what `npm run esp32sim:fetch`
// installed, and fails with the name of the missing piece when it cannot. Nothing in that path downloads anything or reads a
// developer's own temp or home directory, so a clean checkout cannot be green because the tests quietly skipped. Linux; the
// engine-required tests themselves are Linux only, other hosts UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realRoot } from './helpers/repoFixture';

const load = () => import(/* @vite-ignore */ pathToFileURL(path.join(realRoot, 'scripts/esp32sim-fixture.mjs')).href) as Promise<{
  fixturePlan: (o?: { root?: string; env?: Record<string, string | undefined> }) => { dir: string; dest: string; src: string; entries: { at: string; from: string; what: string }[] };
  fixtureProblems: (o?: { root?: string; env?: Record<string, string | undefined> }) => string[];
  prepareFixture: (o?: { root?: string; env?: Record<string, string | undefined> }) => string;
  toolchainDir: (o?: { root?: string; env?: Record<string, string | undefined> }) => string | null;
}>;
const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

describe('the engine fixture the gate builds for the engine-required tests', () => {
  it('links exactly the paths those tests ask for under ESP32SIM_DIR, and nothing outside .cache', async () => {
    const { fixturePlan } = await load();
    const plan = fixturePlan();
    const at = plan.entries.map((e) => e.at);
    for (const want of ['web/wasm/esp32sim.wasm', 'web/wasm/fw/esp32s3_rev0_rom.elf', 'web/wasm/fw/esp32_rev300_rom.elf', 'web/wasm/fw/public', 'hw', 'esp32/tests/fixtures/classic-camera', 'target']) {
      expect(at, `the fixture must provide ${want}`).toContain(want);
    }
    expect(plan.dir).toBe(path.join(realRoot, '.cache/esp32sim-fixture'));
    for (const e of plan.entries) expect(path.isAbsolute(e.from), `${e.at} must come from an absolute source`).toBe(true);
    // every source is the install or the checkout esp32sim:fetch leaves: never a temp or home directory
    for (const e of plan.entries) {
      expect(e.from.startsWith(plan.dest) || e.from.startsWith(plan.src), `${e.at} comes from ${e.from}, which is neither the install nor the checkout`).toBe(true);
    }
  });

  it('names every missing piece, and the remedy, instead of building a half fixture', async () => {
    const { fixtureProblems, prepareFixture } = await load();
    const root = tmp('fixture-empty-');
    try {
      fs.mkdirSync(path.join(root, 'engines/esp32sim'), { recursive: true });
      fs.copyFileSync(path.join(realRoot, 'engines/esp32sim/pin.json'), path.join(root, 'engines/esp32sim/pin.json'));
      const problems = fixtureProblems({ root, env: {} });
      expect(problems.join('\n')).toMatch(/the engine install in .*desktop\/vendor\/esp32sim is not the pinned one/);
      expect(problems.join('\n')).toMatch(/the engine build output \(.*web\/wasm\/esp32sim\.wasm\) is missing/);
      // the ROMs come from the install, which is named once rather than four times
      expect(problems.join('\n')).not.toMatch(/the ESP32-S3 mask ROM/);
      expect(problems.join('\n')).toMatch(/the engine checkout's firmware fixtures/);
      expect(problems.join('\n')).toMatch(/Run: npm run esp32sim:fetch/);
      expect(() => prepareFixture({ root, env: {} })).toThrow(/the engine fixture cannot be built/);
      expect(fs.existsSync(path.join(root, '.cache/esp32sim-fixture')), 'a refused build must not leave a directory behind').toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('builds one symlink per entry from the real install and checkout, and rebuilds instead of trusting an old directory', async () => {
    const { fixturePlan, prepareFixture } = await load();
    const root = tmp('fixture-real-');
    try {
      fs.mkdirSync(path.join(root, 'engines/esp32sim'), { recursive: true });
      fs.copyFileSync(path.join(realRoot, 'engines/esp32sim/pin.json'), path.join(root, 'engines/esp32sim/pin.json'));
      const env = { ESP32SIM_DEST: path.join(realRoot, 'desktop/vendor/esp32sim'), ESP32SIM_SRC: path.join(realRoot, '.cache/esp32sim-src') };
      const plan = fixturePlan({ root, env });
      const stale = path.join(plan.dir, 'stale-from-an-older-run');
      fs.mkdirSync(plan.dir, { recursive: true }); fs.writeFileSync(stale, 'x');
      const dir = prepareFixture({ root, env });
      expect(dir).toBe(plan.dir);
      expect(fs.existsSync(stale), 'the build starts from scratch').toBe(false);
      for (const e of plan.entries) {
        const at = path.join(dir, e.at);
        expect(fs.existsSync(at), `${e.at} must resolve`).toBe(true);
        expect(fs.lstatSync(at).isSymbolicLink(), `${e.at} must be a link, not a copy`).toBe(true);
        expect(fs.realpathSync(at)).toBe(fs.realpathSync(e.from));
      }
      // the build output, not the installed (memory-capped) module: esp32simModuleAbi proves the difference
      const built = fs.readFileSync(path.join(dir, 'web/wasm/esp32sim.wasm'));
      expect(built.equals(fs.readFileSync(path.join(plan.src, 'web/wasm/esp32sim.wasm')))).toBe(true);
      expect(built.equals(fs.readFileSync(path.join(plan.dest, 'esp32sim.wasm'))), 'the fixture must not hand out the installed module as the build output').toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  describe('the checkout the fixture links is the one the install was built from', () => {
    // a temp engine checkout: real fixtures linked in, the build output and HEAD under the test's control
    const fakeSrc = (wasm: Buffer, head: string) => {
      const src = tmp('fixture-src-');
      const real = path.join(realRoot, '.cache/esp32sim-src');
      fs.mkdirSync(path.join(src, '.git')); fs.writeFileSync(path.join(src, '.git/HEAD'), `${head}\n`);
      fs.mkdirSync(path.join(src, 'web/wasm/fw'), { recursive: true }); fs.writeFileSync(path.join(src, 'web/wasm/esp32sim.wasm'), wasm);
      fs.symlinkSync(path.join(real, 'web/wasm/fw/public'), path.join(src, 'web/wasm/fw/public'));
      fs.symlinkSync(path.join(real, 'hw'), path.join(src, 'hw'));
      fs.mkdirSync(path.join(src, 'esp32/tests/fixtures'), { recursive: true });
      fs.symlinkSync(path.join(real, 'esp32/tests/fixtures/classic-camera'), path.join(src, 'esp32/tests/fixtures/classic-camera'));
      fs.symlinkSync(path.join(real, 'target'), path.join(src, 'target'));
      return src;
    };
    const pinCommit = () => JSON.parse(fs.readFileSync(path.join(realRoot, 'engines/esp32sim/pin.json'), 'utf8')).commit as string;
    const probe = async (src: string) => {
      const { fixtureProblems } = await load();
      const root = tmp('fixture-prov-');
      fs.mkdirSync(path.join(root, 'engines/esp32sim'), { recursive: true });
      fs.copyFileSync(path.join(realRoot, 'engines/esp32sim/pin.json'), path.join(root, 'engines/esp32sim/pin.json'));
      try { return fixtureProblems({ root, env: { ESP32SIM_DEST: path.join(realRoot, 'desktop/vendor/esp32sim'), ESP32SIM_SRC: src } }).join('\n'); } finally { fs.rmSync(root, { recursive: true, force: true }); }
    };
    it('the real checkout passes: its build output is the one install.json recorded and HEAD is the pin', async () => {
      expect(await probe(path.join(realRoot, '.cache/esp32sim-src'))).toBe('');
    });
    it('MUTANT: an unrelated 1000-byte wasm in the checkout is refused, naming both hashes', async () => {
      const src = fakeSrc(Buffer.alloc(1000, 1), pinCommit());
      try {
        const out = await probe(src);
        expect(out).toMatch(/build output .*esp32sim\.wasm is not the build the install was made from/);
        expect(out).toMatch(/install\.json records [0-9a-f]{64}/);
        expect(out).toMatch(/the file is [0-9a-f]{64}/);
        expect(out).toMatch(/Run: npm run esp32sim:fetch/);
      } finally { fs.rmSync(src, { recursive: true, force: true }); }
    });
    it('MUTANT: a checkout whose HEAD is not the pinned commit is refused, naming both', async () => {
      const real = fs.readFileSync(path.join(realRoot, '.cache/esp32sim-src/web/wasm/esp32sim.wasm'));
      const src = fakeSrc(real, '0'.repeat(40));
      try {
        const out = await probe(src);
        expect(out).toContain(`checkout HEAD is ${'0'.repeat(40)}`);
        expect(out).toContain(`the pin wants ${pinCommit()}`);
        expect(out).not.toMatch(/not the build the install was made from/);
      } finally { fs.rmSync(src, { recursive: true, force: true }); }
    });
    it('a checkout with no readable HEAD is refused rather than trusted', async () => {
      const real = fs.readFileSync(path.join(realRoot, '.cache/esp32sim-src/web/wasm/esp32sim.wasm'));
      const src = fakeSrc(real, pinCommit()); fs.rmSync(path.join(src, '.git'), { recursive: true });
      try { expect(await probe(src)).toMatch(/checkout HEAD cannot be read/); } finally { fs.rmSync(src, { recursive: true, force: true }); }
    });
  });

  it('a clean checkout with no install stops the gate with the missing piece, and runs no step', async () => {
    const dir = tmp('gate-clean-');
    try {
      fs.mkdirSync(path.join(dir, 'scripts')); fs.mkdirSync(path.join(dir, 'desktop')); fs.mkdirSync(path.join(dir, 'engines/esp32sim'), { recursive: true });
      for (const f of ['gate.mjs', 'gate-lock.mjs', 'gate-env.mjs', 'gate-plan.mjs', 'esp32sim-fixture.mjs', 'esp32sim-lib.mjs', 'wasm-limits.mjs']) fs.copyFileSync(path.join(realRoot, 'scripts', f), path.join(dir, 'scripts', f));
      fs.copyFileSync(path.join(realRoot, 'desktop/esp32simRom.cjs'), path.join(dir, 'desktop/esp32simRom.cjs'));
      fs.copyFileSync(path.join(realRoot, 'engines/esp32sim/pin.json'), path.join(dir, 'engines/esp32sim/pin.json'));
      const r = spawnSync(process.execPath, ['scripts/gate.mjs', '--only=unit-1'], { cwd: dir, encoding: 'utf8' });
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/cannot prepare the engine fixture the unit tests read through ESP32SIM_DIR/);
      expect(r.stderr).toMatch(/desktop\/vendor\/esp32sim is not the pinned one/);
      expect(r.stderr).toMatch(/Run: npm run esp32sim:fetch/);
      expect(r.stdout).not.toContain('=== gate:');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('the fixture is built without downloading anything: no git, cargo, shell or network in the script', () => {
    const src = fs.readFileSync(path.join(realRoot, 'scripts/esp32sim-fixture.mjs'), 'utf8');
    for (const forbidden of ['spawnSync', 'execFileSync', 'execSync', 'child_process', 'https://', 'http://', 'fetch(']) {
      expect(src.includes(forbidden), `esp32sim-fixture.mjs must not contain ${forbidden}: the gate downloads nothing`).toBe(false);
    }
  });

  it('the unit steps get the fixture and the toolchain; the engine steps get neither', async () => {
    const plan = await import(/* @vite-ignore */ pathToFileURL(path.join(realRoot, 'scripts/gate-plan.mjs')).href) as { buildSteps: (o?: { fast?: boolean; only?: string; engineEnv?: Record<string, string> }) => [string, string, string[], Record<string, string>?][] };
    const engineEnv = { ESP32SIM_DIR: '/fixture', XTENSA_CACHE_DIR: '/toolchain' };
    for (const only of [undefined, 'unit-1', 'unit-2']) {
      const unit = plan.buildSteps({ only, engineEnv }).filter((s) => s[0].startsWith('unit tests'));
      expect(unit.length, `${only ?? 'full'} gate runs the unit tests once`).toBe(1);
      expect(unit[0][3], `${only ?? 'full'} gate passes the fixture to the unit tests`).toEqual(engineEnv);
    }
    for (const s of plan.buildSteps({ only: 'engine', engineEnv })) expect(s[3], `${s[0]} must not get ESP32SIM_DIR: the cargo step needs the checkout, not the fixture`).toBeUndefined();
    for (const s of plan.buildSteps({ only: 'static', engineEnv })) expect(s[3], `${s[0]} does not run engine tests`).toBeUndefined();
    // without the fixture (a developer's own vitest run) the steps are unchanged
    expect(plan.buildSteps({ only: 'unit-1' })[0][3]).toBeUndefined();
  });
});
