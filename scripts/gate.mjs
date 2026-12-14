// Local quality gate. No GitHub Actions: run `npm run gate` before every commit/PR.
//   npm run gate            all steps
//   npm run gate -- --fast  skip the production build
//   npm run gate:static | gate:unit-1 | gate:unit-2 | gate:engine   one part each; together they equal the full gate. The engine part
//   has no 2-minute promise: the first build of each crate is slow (warm it is seconds).
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, relative as pathRelative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync } from 'node:fs';
import { fixtureSymlinkProblem, scrubGateEnv } from './gate-env.mjs';
import { buildSteps, PARTS } from './gate-plan.mjs';
import { prepareFixture, toolchainDir } from './esp32sim-fixture.mjs';
import { installStatus, validatePin } from './esp32sim-lib.mjs';
import { acquireGateLock, lockPathFor, lockRefusal, releaseGateLock } from './gate-lock.mjs';
import { writePrintLog } from './gate-print-log.mjs';

scrubGateEnv(process.env); // before any step: see gate-env.mjs
// The gate needs the engine-dependent tests to RUN: a test that skips when its dependency is missing still counts as passed.
// With this set, esp32simBrowserCsp and unmappedFault fail loudly (instead of skipping) when Chrome, the installed engine or the
// toolchain is missing. Install first: npm run esp32sim:fetch (engine) and node scripts/xtensa-toolchain.mjs (toolchain); Chrome too.
// docs/LOCAL-CI.md has the copy-paste remedy.
process.env.ESP32SIM_REQUIRED = '1';

// Tests must not leave files behind in the repo (parallel tests read the real tree). Compare the working tree before and after.
const porcelain = () => { const r = spawnSync('git', ['status', '--porcelain', '-uall'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout : null; };
const treeBefore = porcelain();

const fast = process.argv.includes('--fast');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice('--only='.length) : undefined;
let steps;
try { steps = buildSteps({ fast, only }); } catch (e) { console.error(e.message); process.exit(2); }

if (steps.length === 0) { console.error('gate: this selection has no steps, which would pass without running anything'); process.exit(2); }

// A corpus dump is a run artifact, not a source file: it describes one run of one tree and must never be committed. One was committed
// once and every part passed over it, so every part now refuses to start while one is in the tree. Two scans, because an artifact
// appears in two ways: the package root catches a dump the moment it is written at the root, before it is staged (that is the order
// that produced the file 10: dump written, gate run, git add -A), and the tree walk catches one anywhere else, whether it is already
// committed or still untracked, which is how a dump in a subdirectory got past a scan that read only the tracked list.
// Both are anchored to the package root this file lives in, never to the current directory: run from a subdirectory, a cwd scan sees
// nothing and says nothing, which is a silent pass. A scan that cannot run says so on stdout and in the gate summary, because a wrapper
// that reads only the exit code, or only stderr, must not see a clean pass either.
const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
// One gate per tree, taken before anything reads the tree: a second gate on the same tree shares the working tree and the test run,
// and a red from that is not readable as code. The lock is released however this run ends, so a failed gate does not leave it behind,
// and a lock whose gate is gone is taken over and named rather than honoured.
const lockPath = lockPathFor(pkgRoot);
const gateLock = acquireGateLock({ path: lockPath });
if (!gateLock.ok) {
  // The text comes from lockRefusal, which says which of the three states the lock is in: a live gate holds it, the lock is stale and
  // another gate holds the steal token, or the file cannot be read at all. The sentence here used to name a running gate in all three.
  console.error(lockRefusal({ lockPath, result: gateLock }));
  process.exit(4);
}
console.log(`gate: lock ${lockPath} pid ${process.pid}`);
if (gateLock.stale !== null) console.log(`gate: took the lock over from pid ${gateLock.stale.pid ?? '(none readable)'}, because ${gateLock.stale.reason}: a gate that cannot release its own lock must not stop the next one, and a pid that now belongs to another process is not the gate that wrote it`);
process.on('exit', () => { releaseGateLock({ path: lockPath }); });
// A signal ends the run through process.exit so the release above still runs; SIGKILL cannot be caught, and the stale-pid path covers it.
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(sig, () => process.exit(code));
let scanNote = null;
let pinNote = null;
const head = Buffer.alloc(2048);
// A file the scan cannot open is the one case where the answer is unknown rather than no: it is collected and named in the summary,
// because a permission error must not read as a clean tree. Silence here was the same shape as the empty-sha hole in the merge script.
const unreadable = new Set();
const firstLine = (path) => {
  let text;
  try { const fd = openSync(path, 'r'); const n = readSync(fd, head, 0, head.length, 0); closeSync(fd); text = head.subarray(0, n).toString('utf8'); } catch { unreadable.add(path); return null; }
  return text.split('\n')[0].trim();
};
const looksLikeDump = (path, name) => {
  const first = firstLine(path);
  if (first === null || !first.startsWith('{')) return false;
  // The files a run leaves behind are recognised by name as well as shape: run.json describes the build, and worker-<n>.jsonl carries
  // one line per test. They exist during a run, before the merge writes the dump the header below describes, so a guard that knew only
  // the merged shape was blind for the whole time the artifact was being created.
  if (name === 'run.json' && /"sha"\s*:/.test(first) && /"dirty"\s*:/.test(first)) return true;
  if (/^worker-\d+\.jsonl$/.test(name) && /"out"\s*:/.test(first) && /"notices"\s*:/.test(first)) return true;
  try {
    const o = JSON.parse(first);
    return !!o && typeof o.schema === 'number' && typeof o.cases === 'number' && ('sha' in o || 'dirty' in o);
  } catch { return false; }
};
const strayDump = (() => {
  for (const name of readdirSync(pkgRoot)) {
    let st; try { st = statSync(join(pkgRoot, name)); } catch { continue; }
    if (st.isFile() && looksLikeDump(join(pkgRoot, name), name)) return name;
  }
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', cwd: pkgRoot });
  if (top.status !== 0) {
    scanNote = `the tracked-file dump scan was skipped: git could not name the work tree from ${pkgRoot} (git rev-parse --show-toplevel exited ${top.status}), so a dump that is already committed would not be seen. Only the package root was scanned.`;
    console.log(`gate: ${scanNote}`);
    return null;
  }
  const topRoot = top.stdout.trim();
  if (topRoot !== pkgRoot) {
    console.error(`gate: this gate runs from ${pkgRoot}, but the git work tree above it is ${topRoot}. The dump scan cannot tell which tree to trust, so the gate stops rather than scan the wrong one.`);
    process.exit(2);
  }
  // Every file the tree contains, tracked or not. The tracked list alone missed an untracked dump in a subdirectory: nothing at the
  // root, nothing staged, and the package-root scan sees only the root's own entries. Each name is scanned once even when both lists
  // report it, and a list that cannot be read is named in the summary rather than passed over.
  const tracked = spawnSync('git', ['-C', pkgRoot, 'ls-files', '-z'], { encoding: 'utf8' });
  const untracked = spawnSync('git', ['-C', pkgRoot, 'ls-files', '-o', '--exclude-standard', '-z'], { encoding: 'utf8' });
  const gitFailed = [];
  if (tracked.status !== 0) gitFailed.push(`git ls-files exited ${tracked.status}`);
  if (untracked.status !== 0) gitFailed.push(`git ls-files -o --exclude-standard exited ${untracked.status}`);
  if (gitFailed.length) {
    scanNote = `the tree-wide dump scan was skipped because ${gitFailed.join(' and ')}, so a dump outside the package root would not be seen (one already committed, or one still untracked). Only the package root was scanned.`;
    console.log(`gate: ${scanNote}`);
  }
  const seen = new Set();
  for (const out of [tracked.status === 0 ? tracked.stdout : '', untracked.status === 0 ? untracked.stdout : '']) {
    for (const name of out.split('\0')) {
      if (!name || seen.has(name)) continue;
      seen.add(name);
      if (looksLikeDump(join(pkgRoot, name), basename(name))) return name;
    }
  }
  if (unreadable.size) {
    const names = [...unreadable];
    scanNote = `the dump scan could not read ${names.length === 1 ? 'one file' : `${names.length} files`}, so whether ${names.length === 1 ? 'it is' : 'they are'} a corpus dump is unknown: ${names.join(', ')}. Fix the permissions or remove ${names.length === 1 ? 'it' : 'them'}, then run the gate again.`;
    console.log(`gate: ${scanNote}`);
  }
  return null;
})();
if (strayDump) {
  console.error(`gate: ${strayDump} is a corpus dump, which is a run artifact and not a source file. Delete it: a dump belongs in a directory the merge script writes, never in the tree.`);
  process.exit(2);
}

// Which engine is installed, said out loud before anything runs. A tree left on an older install (the pin bumped on develop, the
// worktree never re-fetched) fails every engine-dependent step with "not the pinned one", which reads like a code failure and is not
// one. The gate names it as an environment problem first, in its own line and in the summary, and refuses to spend ten minutes on
// steps that cannot pass. `--only=static` still runs, because the typecheck, lint and ledgers do not read the engine.
//
// One source of truth for both halves: validatePin() and installStatus() from esp32sim-lib.mjs, the same pair the fixture uses, so a
// MATCH here means the installed engine really is the pinned one - commit, patch hashes, output hashes and the memory cap - and not
// just that two strings were equal. A missing pin is not a failure (a fixture tree has none); an unreadable or invalid pin is, and it
// says which, because "no pin.json" for a file that exists and does not parse is a lie the reader cannot act on.
const enginePin = (() => {
  const dest = join(pkgRoot, 'desktop', 'vendor', 'esp32sim');
  const pinFile = join(pkgRoot, 'engines', 'esp32sim', 'pin.json');
  let pin = null;
  let pinProblem = null;
  let pinAbsent = false;
  try {
    pin = validatePin(JSON.parse(readFileSync(pinFile, 'utf8')));
  } catch (e) {
    if (e && e.code === 'ENOENT') pinAbsent = true;
    else pinProblem = e.message;
  }
  const installFile = join(dest, 'install.json');
  const installPresent = existsSync(installFile);
  const install = pin ? installStatus(pin, dest) : null;
  return { dest, pinFile, pin, pinProblem, pinAbsent, install, installPresent };
})();
const shortSha = (v) => (v ? String(v).slice(0, 12) : 'none');
const engineState = (() => {
  if (enginePin.pinAbsent) return 'NOT CHECKED (no engines/esp32sim/pin.json in this tree)';
  if (enginePin.pinProblem) return `PIN UNREADABLE (${enginePin.pinProblem})`;
  if (enginePin.install?.installed) return 'MATCH';
  if (!enginePin.installPresent) return `NOT INSTALLED (${enginePin.install?.reason ?? 'no install.json'})`;
  return `MISMATCH (${enginePin.install?.reason ?? 'installed engine differs from the pin'})`;
})();
const engineBlocked = engineState.startsWith('MISMATCH') || engineState.startsWith('PIN UNREADABLE');
console.log(`gate: engine pin ${shortSha(enginePin.pin?.commit)} (engines/esp32sim/pin.json) / installed ${shortSha(enginePin.install?.manifest?.commit)} (${enginePin.dest}/install.json) -> ${engineState}`);

// The pin check cannot see this one: a symlinked install passes it and then fails three ESP32-C3 engine tests that load the engine
// through this path, because vite follows the symlink out of the checkout and refuses to load it. Refuse before any part runs, so a
// worktree with a borrowed fixture cannot report a red that looks like code (ledger gate-fixture-through-a-symlink-cannot-load).
const symlinkedFixture = fixtureSymlinkProblem(enginePin.dest);
if (symlinkedFixture) {
  console.error(`gate: ================= ENGINE ENVIRONMENT, NOT CODE =================\ngate: ${symlinkedFixture}. The unit tests load the engine through this path, and a symlink is resolved to its real path outside this checkout, which vite then refuses to load.\ngate: Install the fixture as real files inside this checkout: npm run esp32sim:fetch   (docs/LOCAL-CI.md)\ngate: ================================================================`);
  if (only !== 'static') process.exit(3);
}
if (engineBlocked) {
  pinNote = `engine: ${engineState}`;
  const detail = engineState.startsWith('PIN UNREADABLE')
    ? `engines/esp32sim/pin.json cannot be read: ${enginePin.pinProblem}`
    : `This tree has an engine installed that is not the pinned one: ${enginePin.install?.reason ?? 'unknown'}.`;
  console.error(`gate: ================= ENGINE ENVIRONMENT, NOT CODE =================\ngate: ${detail}\ngate: Every engine-dependent step fails with "not the pinned one" until that is fixed.\ngate: Run: npm run esp32sim:fetch   (docs/LOCAL-CI.md)\ngate: ================================================================`);
  if (only !== 'static') process.exit(3);
}

// The unit parts run the engine-required tests, which read the engine through ESP32SIM_DIR and compile firmware with the toolchain in
// XTENSA_CACHE_DIR. Both are resolved here, from what `npm run esp32sim:fetch` and `node scripts/xtensa-toolchain.mjs` installed in
// this checkout: the gate downloads nothing and falls back to no temp or home directory of its own. A missing piece stops the gate
// with its name, instead of letting the tests skip and the gate report green (ledger gate-quiet-skips-ignore-esp32sim-required).
if (steps.some(([name]) => name.startsWith('unit tests'))) {
  let dir; const toolchain = toolchainDir();
  try { dir = prepareFixture(); } catch (e) {
    console.error(`gate: cannot prepare the engine fixture the unit tests read through ESP32SIM_DIR.\n  ${e.problems.join('\n  ')}`);
    process.exit(2);
  }
  if (!toolchain) {
    console.error('gate: the Xtensa toolchain is not installed, so the engine-required tests cannot compile firmware.\n  Run: node scripts/xtensa-toolchain.mjs   (docs/LOCAL-CI.md)');
    process.exit(2);
  }
  const engineEnv = { ESP32SIM_DIR: dir, XTENSA_CACHE_DIR: toolchain };
  console.log(`gate: engine fixture ${dir}\ngate: toolchain ${toolchain}`);
  steps = buildSteps({ fast, only, engineEnv });
}

const results = [];
for (const [name, cmd, args, env] of steps) {
  console.log(`\n=== gate: ${name} ===`);
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env: env ? { ...process.env, ...env } : process.env });
  results.push({ name, ok: r.status === 0, sec: ((Date.now() - t0) / 1000).toFixed(1) });
  // the engine crates all run even when one fails, so a red crate comes with the state of the other three; every other step stops the gate
  if (r.status !== 0 && !name.startsWith('engine tests: ')) break;
}
const treeAfter = porcelain();
// The gate's own lock is not a file the tests changed: it exists because this gate is running. It is dropped from both sides of the
// comparison, so the comparison stays symmetric. Both forms git prints are matched, measured in a checkout without a .gitignore:
// `git status --porcelain -uall` (what this compares) names the lock file, "?? .cache/gate.lock"; a plain `git status --porcelain`
// collapses it to the directory, "?? .cache/"; and a checkout that tracks the lock shows it as " M .cache/gate.lock". Matching the
// lock's directory as well as its path keeps this true if the status command is ever changed to the collapsed form.
const lockRel = pathRelative(pkgRoot, lockPath).split(sep).join('/');
const lockDirRel = pathRelative(pkgRoot, dirname(lockPath)).split(sep).join('/') + '/';
const withoutLock = (status) => status.split('\n').filter((l) => !l.endsWith(lockRel) && !l.endsWith(lockDirRel)).join('\n');
const beforeStatus = treeBefore === null ? null : withoutLock(treeBefore);
const afterStatus = treeAfter === null ? null : withoutLock(treeAfter);
if (beforeStatus !== null && afterStatus !== null && beforeStatus !== afterStatus && results.every((r) => r.ok)) {
  const before = new Set(beforeStatus.split('\n')); const after = new Set(afterStatus.split('\n'));
  const added = afterStatus.split('\n').filter((l) => l && !before.has(l));
  const gone = beforeStatus.split('\n').filter((l) => l && !after.has(l)).map((l) => `(was in the status before, gone now) ${l}`);
  console.error(`\nThe tests changed files in the repo (they must use a temp folder):\n${[...added, ...gone].join('\n')}`);
  results.push({ name: 'tree untouched by tests', ok: false, sec: '0.0' });
} else if (treeBefore !== null) results.push({ name: 'tree untouched by tests', ok: true, sec: '0.0' });
// This script prints and exits, and nothing on disk survived it, so a verdict quoted from it could not be re-read later - which
// is how a pack once cited a gate that had only printed. It now writes what it printed (sha, parts, verdict) under
// .cache/gate/<head sha>/npm-run-gate.log, and check-gate-log.mjs says plainly when that is all a sha has: a printing run,
// not a per-part gate with logs and stamps.
const headRev = spawnSync('git', ['-C', pkgRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
const headSha = headRev.status === 0 ? headRev.stdout.trim() : '';
const printLog = [];
const say = (line) => { printLog.push(line); console.log(line); };
console.log('\n=== gate summary ===');
console.log(`ENGINE  pin ${shortSha(enginePin.pin?.commit)} / installed ${shortSha(enginePin.install?.manifest?.commit)} ${engineState}`);
if (pinNote) console.log(`NOTE  ${pinNote}: this is the environment, not the code`);
if (engineBlocked && only === 'static') console.log('NOTE  static passed, but the engine environment is wrong: every engine-dependent part would fail until npm run esp32sim:fetch');
if (scanNote) console.log(`NOTE  ${scanNote}`);
for (const r of results) say(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name} (${r.sec}s)`);
const failed = results.some((r) => !r.ok) || results.filter((r) => r.name !== 'tree untouched by tests').length < steps.length;
say(failed ? 'GATE FAILED' : only ? `GATE PART PASSED: ${only} (not the full gate: run every part, ${PARTS.join(', ')}, or npm run gate)` : 'GATE PASSED');
if (headSha) {
  try {
    const file = writePrintLog(pkgRoot, headSha, { only, lines: printLog });
    console.log(`gate: wrote ${pathRelative(pkgRoot, file)}`);
  } catch (e) {
    console.log(`gate: could not write the printing log (${e instanceof Error ? e.message : String(e)}); the verdict above still stands`);
  }
}
process.exit(failed ? 1 : 0);
