// The engine fixture directory the engine-required tests read through ESP32SIM_DIR, built from what `npm run esp32sim:fetch` has
// already installed. The gate builds it before the unit parts, so a checkout either gets a fixture made of the pinned install, or a
// failure that names the piece that is missing. Nothing here downloads anything (no git, no cargo, no network) and nothing reads a
// developer's own /tmp: the sources are desktop/vendor/esp32sim (the install) and .cache/esp32sim-src (the checkout the install was
// built from), both of which esp32sim:fetch creates.
//   node scripts/esp32sim-fixture.mjs           build it, print the path
//   node scripts/esp32sim-fixture.mjs --check   report what is missing (exit 1) and write nothing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installStatus, validatePin } from './esp32sim-lib.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * What the fixture is made of, and where each piece comes from. Pure: reads nothing, writes nothing.
 * `at` is the path inside the fixture (the paths the tests ask for under ESP32SIM_DIR); `from` is the installed or checked-out
 * file it links to; `what` is how the piece is named when it is missing.
 */
export function fixturePlan({ root = repo, env = process.env } = {}) {
  const dest = env.ESP32SIM_DEST || path.join(root, 'desktop', 'vendor', 'esp32sim');
  const src = env.ESP32SIM_SRC || path.join(root, '.cache', 'esp32sim-src');
  const installed = (f) => path.join(dest, f);
  const checkedOut = (...p) => path.join(src, ...p);
  return {
    dir: path.join(root, '.cache', 'esp32sim-fixture'),
    dest,
    src,
    entries: [
      // the build output, not the install: esp32simModuleAbi checks that the built module declares no memory maximum and that the
      // installer's rewrite adds one, which the installed copy already carries
      { at: 'web/wasm/esp32sim.wasm', from: checkedOut('web', 'wasm', 'esp32sim.wasm'), what: `the engine build output (${checkedOut('web', 'wasm', 'esp32sim.wasm')})` },
      // some files accept the flat name (unmappedFaultClassic looks for either)
      { at: 'esp32sim.wasm', from: checkedOut('web', 'wasm', 'esp32sim.wasm'), what: `the engine build output (${checkedOut('web', 'wasm', 'esp32sim.wasm')})` },
      { at: 'web/wasm/fw/esp32s3_rev0_rom.elf', from: installed('roms/esp32s3_rev0_rom.elf'), what: `the ESP32-S3 mask ROM (${installed('roms/esp32s3_rev0_rom.elf')})` },
      { at: 'web/wasm/fw/esp32_rev300_rom.elf', from: installed('roms/esp32_rev300_rom.elf'), what: `the classic ESP32 mask ROM (${installed('roms/esp32_rev300_rom.elf')})` },
      { at: 'web/wasm/fw/public', from: checkedOut('web', 'wasm', 'fw', 'public'), what: `the engine checkout's firmware fixtures (${checkedOut('web', 'wasm', 'fw', 'public')})` },
      { at: 'hw', from: checkedOut('hw'), what: `the engine checkout's captured hardware data (${checkedOut('hw')})` },
      { at: 'esp32/tests/fixtures/classic-camera', from: checkedOut('esp32', 'tests', 'fixtures', 'classic-camera'), what: `the engine checkout's classic-camera image (${checkedOut('esp32', 'tests', 'fixtures', 'classic-camera')})` },
      // the cargo build directory the engine build left behind: unmappedFaultClassic reads the fresh module from it to prove the
      // engine it runs is the one just built
      { at: 'target', from: checkedOut('target'), what: `the engine checkout's cargo target directory (${checkedOut('target')})` },
    ],
  };
}

/** The pieces that are missing, each named with the remedy. Empty means the fixture can be built. */
export function fixtureProblems({ root = repo, env = process.env } = {}) {
  const plan = fixturePlan({ root, env });
  const problems = [];
  // The install is checked against the pin, not only for the file's presence: an install left behind by an older pin (fewer patches,
  // an older engine) is the failure that made a green gate possible with these tests skipped, so it is named as such.
  let installedOk = false;
  try {
    const pin = validatePin(JSON.parse(fs.readFileSync(path.join(root, 'engines', 'esp32sim', 'pin.json'), 'utf8')));
    const st = installStatus(pin, plan.dest);
    installedOk = st.installed;
    if (!st.installed) problems.push(`the engine install in ${plan.dest} is not the pinned one: ${st.reason}`);
  } catch (e) {
    problems.push(`engines/esp32sim/pin.json cannot be read: ${e.message}`);
  }
  for (const e of plan.entries) {
    if (e.from.startsWith(plan.dest) && !installedOk) continue; // already named above, once
    if (!fs.existsSync(e.from)) problems.push(`${e.what} is missing`);
  }
  if (problems.length) problems.push('Run: npm run esp32sim:fetch   (docs/LOCAL-CI.md describes what it downloads and builds)');
  return problems;
}

/**
 * Builds the fixture: one symlink per entry, into `.cache/esp32sim-fixture` (git-ignored). Rebuilt from scratch every time, so a
 * changed install or checkout is picked up. Returns its path. Throws with `problems` (see fixtureProblems) when it cannot be built.
 */
export function prepareFixture({ root = repo, env = process.env } = {}) {
  const problems = fixtureProblems({ root, env });
  if (problems.length) {
    const e = new Error(`the engine fixture cannot be built:\n  ${problems.join('\n  ')}`);
    e.problems = problems;
    throw e;
  }
  const plan = fixturePlan({ root, env });
  fs.rmSync(plan.dir, { recursive: true, force: true });
  for (const e of plan.entries) {
    const at = path.join(plan.dir, e.at);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(e.from, at);
  }
  return plan.dir;
}

/**
 * The Xtensa toolchain the engine-required tests compile firmware with. Explicit, in one place: the gate exports this as
 * XTENSA_CACHE_DIR, so nothing depends on a home directory by accident. `null` when it is not installed here.
 */
export function toolchainDir({ root = repo, env = process.env } = {}) {
  const name = 'xtensa-esp-elf-16.2.0_20261109';
  const candidates = [env.XTENSA_CACHE_DIR, path.join(root, '.cache', 'tars-toolchain'), path.join(env.HOME ?? '', '.cache', 'tars-toolchain')];
  return candidates.find((c) => !!c && fs.existsSync(path.join(c, name))) ?? null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = fixtureProblems();
  if (process.argv.includes('--check')) {
    console.log(problems.length ? `esp32sim fixture: cannot be built\n  ${problems.join('\n  ')}` : `esp32sim fixture: can be built at ${fixturePlan().dir}`);
    process.exit(problems.length ? 1 : 0);
  }
  if (problems.length) { console.error(`esp32sim fixture: cannot be built\n  ${problems.join('\n  ')}`); process.exit(1); }
  console.log(prepareFixture());
  const tc = toolchainDir();
  console.log(tc ? `toolchain: ${tc}` : 'toolchain: NOT FOUND (node scripts/xtensa-toolchain.mjs)');
}
