// Runs the engine's own Rust tests for ONE crate, on the engine as this repo pins it: a clean checkout of the pinned commit with
// every patch in engines/esp32sim/pin.json applied in order. The gate runs this once per crate, as separate steps, so one failing
// crate is named, and gate.mjs runs all four even when one fails. A missing engine checkout or a missing cargo is a FAILURE, never a skip: a gate that
// quietly skips the engine tests passes patches whose tests were never run.
//   node scripts/engine-cargo-test.mjs <crate>        crate is one of ENGINE_CRATES
// Engine checkout: ESP32SIM_DIR, else .cache/esp32sim-src (what `npm run esp32sim:fetch` and docs/LOCAL-CI.md set up).
// Needs the Rust toolchain from docs/LOCAL-CI.md. The first build of a crate is slow; builds are cached in .cache/engine-test-target.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPatches, validatePin } from './esp32sim-lib.mjs';
import { ENGINE_CRATES } from './gate-plan.mjs';


const fail = (m) => { console.error(`engine-cargo-test: ${m}`); process.exit(1); };
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const crate = process.argv[2];
  if (!ENGINE_CRATES.includes(crate)) fail(`usage: node scripts/engine-cargo-test.mjs <${ENGINE_CRATES.join('|')}>`);
  const engine = path.resolve(process.env.ESP32SIM_DIR || path.join(repo, '.cache/esp32sim-src'));
  if (!fs.existsSync(path.join(engine, '.git'))) fail(`no engine checkout at ${engine}. Run npm run esp32sim:fetch or set ESP32SIM_DIR (docs/LOCAL-CI.md).`);
  const probe = spawnSync('cargo', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    // a rustup install puts cargo in ~/.cargo/bin, which a non-login shell (a gate launched from a script or a service) does not have on PATH
    const home = path.join(process.env.HOME ?? '', '.cargo', 'bin');
    const hint = process.env.HOME && fs.existsSync(path.join(home, 'cargo')) ? ` cargo IS installed: found in ${home}, which is not on PATH. Run: export PATH="${home}:$PATH" and run the gate again.` : '';
    fail(`cargo is not on PATH.${hint} The gate needs the Rust toolchain (rustup, wasm32-unknown-unknown, git); see docs/LOCAL-CI.md.`);
  }
  const pinText = fs.readFileSync(path.join(repo, 'engines/esp32sim/pin.json'), 'utf8');
  const pin = validatePin(JSON.parse(pinText));
  // a patch edited without updating its recorded sha256 must not be tested as if it were the pinned one
  const problems = checkPatches(pin, path.join(repo, 'engines/esp32sim'));
  if (problems.length) fail(`engine pin does not match its patches: ${problems.join('; ')}`);
  const git = (args, cwd) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) fail(`git ${args.join(' ')} failed: ${String(r.stderr).trim().split('\n').slice(0, 3).join(' | ')}`); return r.stdout; };
  // one patched checkout per pin content, reused by the four crate steps and by later runs
  const key = crypto.createHash('sha256').update(pinText).update(pin.patches.map((p) => fs.readFileSync(path.join(repo, 'engines/esp32sim', p.file))).join('\0')).digest('hex').slice(0, 12);
  // reuse only what this user owns and nobody else can write: a planted tree or marker is rebuilt, not trusted
  const ownedAndPrivate = (p) => { try { const st = fs.statSync(p); return (typeof process.getuid !== 'function' || st.uid === process.getuid()) && (st.mode & 0o022) === 0; } catch { return false; } };
  // kept under the repository's own .cache (owner-only), not a predictable path in the shared temp folder
  const base = path.join(repo, '.cache/engine-test-checkouts');
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  if (!ownedAndPrivate(base)) fail(`${base} is not owned by this user or is writable by others; fix its owner and mode (chmod 700) or remove it.`);
  const wt = path.join(base, key);
  const marker = path.join(base, `${key}.state`);
  // what the checkout must look like: the pinned commit plus exactly the patches, nothing else
  const fingerprint = () => `${git(['rev-parse', 'HEAD'], wt).trim()}\n${crypto.createHash('sha256').update(git(['status', '--porcelain=v1', '-uall'], wt)).update(git(['diff', 'HEAD', '--binary'], wt)).digest('hex')}`;
  const reusable = fs.existsSync(wt) && fs.existsSync(marker) && ownedAndPrivate(base) && ownedAndPrivate(wt) && ownedAndPrivate(marker) && (() => { try { const f = fingerprint(); return f.split('\n')[0] === pin.commit && f === fs.readFileSync(marker, 'utf8'); } catch { return false; } })();
  if (!reusable) {
    fs.rmSync(wt, { recursive: true, force: true }); fs.rmSync(marker, { force: true });
    spawnSync('git', ['worktree', 'prune'], { cwd: engine });
    git(['worktree', 'add', '-f', '--detach', wt, pin.commit], engine);
    for (const p of pin.patches) git(['apply', '--whitespace=nowarn', path.join(repo, 'engines/esp32sim', p.file)], wt);
    fs.writeFileSync(marker, fingerprint());
  }
  console.log(`engine tests: checkout ${reusable ? 'reused' : 'rebuilt'}`);
  console.log(`engine tests: ${crate} on ${pin.commit.slice(0, 12)} + ${pin.patches.length} patch(es) (${pin.patches.map((p) => path.basename(p.file).slice(0, 4)).join(' ')})`);
  const target = path.join(repo, '.cache/engine-test-target');
  const r = spawnSync('cargo', ['test', '-p', crate], { cwd: wt, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, CARGO_TARGET_DIR: target } });
  if (r.error) fail(`cargo did not run: ${r.error.message}`);
  process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
  if (r.status !== 0) process.exit(1);
  // an exit code is not evidence that tests ran: a shim, a filtered crate or an empty run also exits 0. Count what cargo reports.
  const lines = `${r.stdout}\n${r.stderr}`.split('\n').filter((l) => /^test result: /.test(l));
  let passed = 0; let failed = 0;
  for (const l of lines) { const m = /^test result: (\w+)\. (\d+) passed; (\d+) failed/.exec(l); if (!m) fail(`unreadable result line: ${l}`); passed += Number(m[2]); failed += Number(m[3]); if (m[1] !== 'ok') failed += 1; }
  if (!lines.length) fail(`${crate}: cargo printed no "test result" line, so no test ran`);
  if (failed > 0) fail(`${crate}: ${failed} failed`);
  if (passed === 0) fail(`${crate}: zero tests passed`);
  // floors and canary test names live in engines/esp32sim/gate-canaries.json, where a reviewer can see them
  const spec = JSON.parse(fs.readFileSync(path.join(repo, 'engines/esp32sim/gate-canaries.json'), 'utf8')).crates?.[crate];
  if (!spec) fail(`no floor or canaries for ${crate} in engines/esp32sim/gate-canaries.json`);
  const floor = spec.floor;
  if (!Number.isInteger(floor) || floor < 1) fail(`${crate}: floor in engines/esp32sim/gate-canaries.json must be an integer of at least 1 (found ${JSON.stringify(floor)})`);
  if (!Array.isArray(spec.canaries) || spec.canaries.length < 2 || spec.canaries.some((n) => typeof n !== 'string' || !n.trim())) fail(`${crate}: canaries in engines/esp32sim/gate-canaries.json must be a list of at least 2 non-empty test names`);
  if (passed < floor) fail(`${crate}: only ${passed} tests passed, below the floor of ${floor}. Tests were removed or filtered.`);
  const out = new Set(`${r.stdout}\n${r.stderr}`.split('\n').map((l) => l.trim()));
  const missing = spec.canaries.filter((n) => !out.has(`test ${n} ... ok`));
  if (missing.length) fail(`${crate}: canary test(s) did not run and pass: ${missing.join(', ')}. A test was removed, renamed or skipped; update engines/esp32sim/gate-canaries.json only on purpose.`);
  const minLines = spec.minResultLines;
  if (!Number.isInteger(minLines) || minLines < 1) fail(`${crate}: minResultLines in engines/esp32sim/gate-canaries.json must be an integer of at least 1 (found ${JSON.stringify(minLines)})`);
  if (lines.length < minLines) fail(`${crate}: cargo printed ${lines.length} "test result" line(s), below the minimum of ${minLines}. Whole test binaries did not run (a filter, a shim, or removed test targets).`);
  console.log(`engine tests: ${crate}: ${passed} passed across ${lines.length} test binaries (floor ${floor})`);
  process.exit(0);
}
