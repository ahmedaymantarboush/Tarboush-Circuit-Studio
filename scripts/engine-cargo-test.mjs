// Runs the engine's own Rust tests for ONE crate, on the engine as this repo pins it: a clean checkout of the pinned commit with
// every patch in engines/esp32sim/pin.json applied in order. The gate runs this once per crate, as separate steps, so one failing
// crate is named and the others still report. A missing engine checkout or a missing cargo is a FAILURE, never a skip: a gate that
// quietly skips the engine tests passes patches whose tests were never run.
//   node scripts/engine-cargo-test.mjs <crate>        crate is one of ENGINE_CRATES
// Engine checkout: ESP32SIM_DIR, else .cache/esp32sim-src (what `npm run esp32sim:fetch` and docs/LOCAL-CI.md set up).
// Needs the Rust toolchain from docs/LOCAL-CI.md. The first build of a crate is slow; builds are cached in .cache/engine-test-target.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePin } from './esp32sim-lib.mjs';
import { ENGINE_CRATES } from './gate-plan.mjs';


const fail = (m) => { console.error(`engine-cargo-test: ${m}`); process.exit(1); };
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const crate = process.argv[2];
  if (!ENGINE_CRATES.includes(crate)) fail(`usage: node scripts/engine-cargo-test.mjs <${ENGINE_CRATES.join('|')}>`);
  const engine = path.resolve(process.env.ESP32SIM_DIR || path.join(repo, '.cache/esp32sim-src'));
  if (!fs.existsSync(path.join(engine, '.git'))) fail(`no engine checkout at ${engine}. Run npm run esp32sim:fetch or set ESP32SIM_DIR (docs/LOCAL-CI.md).`);
  const probe = spawnSync('cargo', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) fail('cargo is not available. The gate needs the Rust toolchain (rustup, wasm32-unknown-unknown, git); see docs/LOCAL-CI.md.');
  const pinText = fs.readFileSync(path.join(repo, 'engines/esp32sim/pin.json'), 'utf8');
  const pin = validatePin(JSON.parse(pinText));
  const git = (args, cwd) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); if (r.status !== 0) fail(`git ${args.join(' ')} failed: ${String(r.stderr).trim().split('\n').slice(0, 3).join(' | ')}`); };
  // one patched checkout per pin content, reused by the four crate steps and by later runs
  const key = crypto.createHash('sha256').update(pinText).update(pin.patches.map((p) => fs.readFileSync(path.join(repo, 'engines/esp32sim', p.file))).join('\0')).digest('hex').slice(0, 12);
  const wt = path.join(os.tmpdir(), `tars-engine-tests-${key}`);
  if (!fs.existsSync(path.join(wt, '.patched'))) {
    fs.rmSync(wt, { recursive: true, force: true });
    spawnSync('git', ['worktree', 'prune'], { cwd: engine });
    git(['worktree', 'add', '-f', '--detach', wt, pin.commit], engine);
    for (const p of pin.patches) git(['apply', '--whitespace=nowarn', path.join(repo, 'engines/esp32sim', p.file)], wt);
    fs.writeFileSync(path.join(wt, '.patched'), `${pin.patches.length} patches\n`);
  }
  console.log(`engine tests: ${crate} on ${pin.commit.slice(0, 12)} + ${pin.patches.length} patch(es) (${pin.patches.map((p) => p.file.slice(0, 4)).join(' ')})`);
  const target = path.join(repo, '.cache/engine-test-target');
  const r = spawnSync('cargo', ['test', '-p', crate], { cwd: wt, stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target } });
  if (r.error) fail(`cargo did not run: ${r.error.message}`);
  process.exit(r.status === 0 ? 0 : 1);
}
