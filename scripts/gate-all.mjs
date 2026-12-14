#!/usr/bin/env node
// One runnable driver for the whole gate, on a named sha, with per-part logs that carry the sha they ran on.
//
//   node scripts/gate-all.mjs --sha 9d0a1eac3 [--resume] [--timeout 1800]
//
// Why this exists, in B's terms: the gate had four parts but no single command that runs them against a sha and leaves a record
// anybody can check. What a reviewer needs to see, and what this writes, is: the tree state before and after, one log per part
// whose first line names the sha and the driver, both hashes of that log (raw and gzipped), the per-file case counts for the test
// files the commit touches, and a summary that a second command can verify.
//
// Exit status: 0 all four parts green, 1 a part failed (the failing step and its first failure line are printed), 2 the run was
// refused (wrong sha, dirty tree, or another gate on this tree).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS } from './gate-plan.mjs';
import { nextRun as firstFreeRun, stampName, stampPathFor } from './gate-run-names.mjs';
import { gateModuleDigest } from './gate-modules.mjs';

const args = process.argv.slice(2);
const opt = (name) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : args[args.indexOf(hit) + 1];
};
const wantSha = opt('sha');
const resume = args.includes('--resume');
const timeoutMs = Number(opt('timeout') ?? 1800) * 1000;
if (!wantSha) { console.error('gate-all: need --sha <sha>; this driver runs a gate against a named commit, never against whatever happens to be checked out'); process.exit(2); }

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const git = (...a) => spawnSync('git', a, { cwd: pkgRoot, encoding: 'utf8' });
const status = () => (git('status', '--porcelain', '-uall').stdout ?? '').trim();
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
// The driver's own hash, over its whole closure: the entry file alone left a change to gate-run-names.mjs, gate-plan.mjs or
// gate-print-log.mjs invisible, so a summary's driver sha could not pin the modules that ran. (The old /tmp driver hashed "$0",
// so a relative path, a symlink or an edit mid-run gave different hashes for the same run.)
const driver = gateModuleDigest(pkgRoot);
const driverSha = driver.digest;

const head = (git('rev-parse', 'HEAD').stdout ?? '').trim();
const branch = (git('rev-parse', '--abbrev-ref', 'HEAD').stdout ?? '').trim();
if (!head.startsWith(wantSha)) {
  console.error(`gate-all: the tree is at ${head} (${branch}) and the sha asked for is ${wantSha}. Check it out first; a gate that ran on some other commit is the thing this refuses.`);
  process.exit(2);
}
const before = status();
if (before !== '') {
  console.error(`gate-all: the tree is not clean, so the logs would describe a tree that is not the commit:\n${before}`);
  process.exit(2);
}
const outDir = join(pkgRoot, '.cache', 'gate', head);
mkdirSync(outDir, { recursive: true });
console.log(`gate-all: sha ${head} branch ${branch} driver ${driverSha} over ${driver.files.length} modules`);
console.log(`gate-all: tree before: clean (${git('status', '--porcelain', '-uall').stdout.trim() === '' ? 'no paths differ from the commit' : 'DIRTY'})`);

// The test files this commit touches, so the per-file counts below answer a question about the commit rather than about the suite.
const touched = (() => {
  const parent = git('rev-parse', `${head}^`).status === 0 ? `${head}^` : null;
  if (!parent) return [];
  const diff = git('diff', '--name-only', parent, head).stdout ?? '';
  return diff.split('\n').filter((f) => /\.(test|spec)\.tsx?$/.test(f));
})();

const strip = (s) => s.replace(/\u001b\[[0-9;]*m/g, '');
const perFile = (log) => {
  const counts = {};
  for (const m of strip(log).matchAll(/^\s*✓\s+(\S+\.(?:test|spec)\.tsx?)\s+\((\d+) tests?\)/gm)) counts[m[1]] = Number(m[2]);
  return counts;
};
const firstFailure = (log) => {
  const line = strip(log).split('\n').find((l) => /^\s*(×|FAIL|AssertionError)/.test(l));
  return line ? line.trim() : null;
};

// Preflight, before any part runs. The first version of this driver found cargo missing only when the engine part reached it,
// after the other three parts had already been stamped green: the run was red overall, but it spent twelve minutes saying what
// one command says at once, and a reader could easily have taken the three green stamps for a gate. A toolchain that is not
// there is a refusal, not a failed part.
//
// PATH rule: the caller's PATH wins. The Rust toolchain lives in ~/.cargo/bin, which a non-login shell does not have, so that
// directory is appended (not prepended) only when cargo is missing from the caller's PATH.
const onPath = (cmd, path) => spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', env: { ...process.env, PATH: path } }).status === 0;
let childPath = process.env.PATH ?? '';
if (!onPath('cargo', childPath)) childPath = `${childPath}:${join(process.env.HOME ?? '', '.cargo', 'bin')}`;
const missingTools = ['node', 'npm', 'git', 'cargo'].filter((cmd) => !onPath(cmd, childPath));
if (missingTools.length) {
  console.error(`gate-all: REFUSING before any part ran: ${missingTools.join(', ')} not found on PATH. PATH was "${process.env.PATH ?? ''}" and with ~/.cargo/bin appended is "${childPath}". No part has run, so no stamp exists for this sha and nothing here can be read as a green gate.`);
  process.exit(2);
}
console.log(`gate-all: preflight: node, npm, git and cargo all resolve; cargo ${onPath('cargo', process.env.PATH ?? '') ? 'was already on the caller\'s PATH' : 'was found in ~/.cargo/bin, appended to PATH'}`);

const summary = { sha: head, branch, driver_sha256: driverSha, driver_files: driver.files, started_at: new Date().toISOString(), parts: [], touched };
let failedPart = null;
// One log AND one stamp per part per run. A stamp per part per sha was not enough: after a red run and a green re-run the red
// log survived with nothing naming it, and the stamp and summary.json described only the green one, so the earlier run left no
// record that it had happened. Every run now writes <part>.runN.log and <part>.stamp.runN.json, run 1 included: a bare
// <part>.log was the OLDER run in a directory holding two attempts, so on 2026-12-14 a person opening .cache/gate/<sha>/static.log
// read attempt 1 believing it was the verdict. summary.json keeps every run of this invocation in `runs`, and the latest run per
// part in `parts`.
// The run number and both names come from gate-run-names.mjs, so a number an older run already occupies (including the bare
// names that are run 1 in a directory written before 2026-12-14) is never handed out again.
const taken = (f) => existsSync(join(outDir, f));
const nextRun = (part) => firstFreeRun(part, taken);
const latestStamp = (part) => {
  for (let n = 99; n >= 1; n--) {
    const path = join(outDir, stampPathFor(part, n, taken));
    if (existsSync(path)) return { run: n, path, stamp: JSON.parse(readFileSync(path, 'utf8')) };
  }
  return null;
};

const runs = [];
for (const part of PARTS) {
  let reused = null;
  if (resume) {
    const latest = latestStamp(part);
    if (latest) {
      const { stamp } = latest;
      const named = stamp.log ?? null;
      const stampedLog = named ? join(outDir, named) : null;
      // Name the condition that failed, one by one: the first version printed "(rc=0)" whether the reason was a changed hash, a
      // missing log or a different sha, which sends a reader looking in the wrong place.
      const why = [];
      if (stamp.sha !== head) why.push(`it ran on ${stamp.sha}`);
      if (stamp.rc !== 0) why.push(`its rc was ${stamp.rc}`);
      if (!stampedLog) why.push('it names no log');
      else if (!existsSync(stampedLog)) why.push(`its log ${named} is gone`);
      else if (sha256(readFileSync(stampedLog)) !== stamp.log_raw_sha256) why.push(`its log ${named} no longer hashes to the stamp`);
      if (why.length === 0) reused = latest;
      else console.log(`gate-all: ${part} rerunning, because ${why.join('; ')}`);
    }
  }
  if (reused) {
    console.log(`gate-all: ${part} reused, run ${reused.run} stamped rc=0 on this sha (${reused.stamp.secs}s, log ${reused.stamp.log})`);
    runs.push(reused.stamp);
    continue;
  }
  if (failedPart) {
    runs.push({ part, run: null, sha: head, branch, rc: 'skipped', secs: null, log: null, counts: null, log_raw_sha256: null, log_gz_sha256: null, skipped_because: failedPart });
    continue;
  }
  const slot = nextRun(part);
  if (!slot) {
    console.error(`gate-all: REFUSING to run ${part}: ${outDir} already holds 99 runs of it and this driver never overwrites a log. Move the directory aside first.`);
    process.exit(2);
  }
  const logPath = join(outDir, slot.logName);
  // The head line goes into the log BEFORE the part runs, so a part killed mid-run still leaves a log that names its sha.
  const header = `part=${part} run=${slot.run} sha=${head} branch=${branch} driver_sha256=${driverSha} start=${new Date().toISOString()}\n`;
  writeFileSync(logPath, header);
  const t0 = Date.now();
  const run = spawnSync('npm', ['run', '--silent', `gate:${part}`], {
    cwd: pkgRoot, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ESP32SIM_REQUIRED: '1', PATH: childPath },
  });
  const secs = Math.round((Date.now() - t0) / 1000);
  const log = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  writeFileSync(logPath, header + log + `\nrc=${run.status} secs=${secs} end=${new Date().toISOString()}\n`);
  const raw = readFileSync(logPath);
  const counts = (strip(log).match(/^\s*Tests\s+(.+)$/m) ?? [, '(no Tests line)'])[1].trim();
  const gz = spawnSync('gzip', ['-9', '-c', logPath], { maxBuffer: 256 * 1024 * 1024 });
  const stamp = {
    part, run: slot.run, sha: head, branch, driver_sha256: driverSha, rc: run.status, secs, counts, log: slot.logName,
    files: perFile(log), touched_files: Object.fromEntries(Object.entries(perFile(log)).filter(([f]) => touched.includes(f))),
    first_failure: run.status === 0 ? null : firstFailure(log),
    log_raw_sha256: sha256(raw),
    log_gz_sha256: gz.status === 0 ? sha256(gz.stdout) : null,
  };
  writeFileSync(join(outDir, slot.stampName), `${JSON.stringify(stamp, null, 2)}\n`);
  if (gz.status === 0) writeFileSync(join(outDir, `${slot.logName}.gz`), gz.stdout);
  runs.push(stamp);
  console.log(`gate-all: ${part} rc=${run.status} ${secs}s ${counts} log=${slot.logName} run=${slot.run} log_raw_sha256 ${stamp.log_raw_sha256} log_gz_sha256 ${stamp.log_gz_sha256}`);
  if (run.status !== 0) {
    failedPart = part;
    console.log(`gate-all: ${part} FAILED, first failure line: ${stamp.first_failure ?? '(none matched; read the log)'}`);
  }
}

// The latest run of each part decides the gate; every run stays in `runs`, so a red-then-green pair is visible in the summary
// and not only in the directory listing.
const latestPerPart = PARTS.map((p) => runs.filter((r) => r.part === p).pop()).filter(Boolean);
summary.runs = runs;
summary.parts = latestPerPart;

const after = status();
summary.tree_before = 'clean';
summary.tree_after = after === '' ? 'clean' : after;
summary.finished_at = new Date().toISOString();
summary.all_green = summary.parts.length === PARTS.length && summary.parts.every((p) => p.rc === 0);
writeFileSync(join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);

console.log(`gate-all: tree after: ${after === '' ? 'clean' : `DIRTY, ${after.split('\n').length} path(s) differ, and a part that leaves files behind is a finding`}`);
if (touched.length) {
  console.log('gate-all: per-file case counts for the test files this commit touches');
  for (const f of touched) {
    const n = summary.parts.map((p) => p.touched_files?.[f]).filter((v) => typeof v === 'number');
    console.log(`gate-all:   ${f}: ${n.length ? n.join(' + ') : 'not run by any part in this gate'}`);
  }
}
console.log(`gate-all: summary ${join(outDir, 'summary.json')}`);
process.exit(summary.all_green ? 0 : 1);
