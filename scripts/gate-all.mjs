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
// The driver's own hash, from its resolved absolute path, taken once: the old /tmp driver hashed "$0", so a relative path, a
// symlink or an edit mid-run gave different hashes for the same run and no stamp could be trusted to name its driver.
const driverSha = sha256(readFileSync(resolve(fileURLToPath(import.meta.url))));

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
console.log(`gate-all: sha ${head} branch ${branch} driver ${driverSha}`);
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

const summary = { sha: head, branch, driver_sha256: driverSha, started_at: new Date().toISOString(), parts: [], touched };
let failedPart = null;
// One log per part per run, never one per part per sha. A red run followed by a green one on the same sha is the case item 2
// exists for, and the first version of this driver made it unrepresentable: it wrote <part>.log every time, so the green
// re-run overwrote the red one and the red evidence was gone. A run that finds <part>.log taken writes <part>.run2.log, then
// <part>.run3.log, and the stamp names the file it refers to.
const nextLogPath = (part) => {
  const first = join(outDir, `${part}.log`);
  if (!existsSync(first)) return first;
  for (let n = 2; n < 100; n++) {
    const next = join(outDir, `${part}.run${n}.log`);
    if (!existsSync(next)) return next;
  }
  throw new Error(`gate-all: ${part} already has 99 logs under ${outDir}; refusing to overwrite any of them`);
};

for (const part of PARTS) {
  const stampPath = join(outDir, `${part}.stamp.json`);
  if (resume && existsSync(stampPath)) {
    const stamp = JSON.parse(readFileSync(stampPath, 'utf8'));
    const stampedLog = join(outDir, stamp.log ?? `${part}.log`);
    if (!existsSync(stampedLog)) {
      console.log(`gate-all: ${part} has a stamp but its log ${stamp.log} is gone, rerunning it`);
    } else if (stamp.sha === head && sha256(readFileSync(stampedLog)) === stamp.log_raw_sha256 && stamp.rc === 0) {
      console.log(`gate-all: ${part} reused, stamped rc=0 on this sha (${stamp.secs}s, log ${stamp.log})`);
      summary.parts.push(stamp);
      continue;
    } else {
      console.log(`gate-all: ${part} stamp is not a green run on this sha with an unchanged log (rc=${stamp.rc}), rerunning it`);
    }
  }
  if (failedPart) {
    summary.parts.push({ part, rc: 'skipped', secs: null, log: null, counts: null, log_raw_sha256: null, log_gz_sha256: null, skipped_because: failedPart });
    continue;
  }
  const logPath = nextLogPath(part);
  const logName = logPath.slice(outDir.length + 1);
  // The head line goes into the log BEFORE the part runs, so a part killed mid-run still leaves a log that names its sha.
  const header = `part=${part} sha=${head} branch=${branch} driver_sha256=${driverSha} start=${new Date().toISOString()}\n`;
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
    part, sha: head, branch, driver_sha256: driverSha, rc: run.status, secs, counts, log: logName,
    files: perFile(log), touched_files: Object.fromEntries(Object.entries(perFile(log)).filter(([f]) => touched.includes(f))),
    first_failure: run.status === 0 ? null : firstFailure(log),
    log_raw_sha256: sha256(raw),
    log_gz_sha256: gz.status === 0 ? sha256(gz.stdout) : null,
  };
  writeFileSync(stampPath, `${JSON.stringify(stamp, null, 2)}\n`);
  if (gz.status === 0) writeFileSync(join(outDir, `${logName}.gz`), gz.stdout);
  summary.parts.push(stamp);
  console.log(`gate-all: ${part} rc=${run.status} ${secs}s ${counts} log=${logName} log_raw_sha256 ${stamp.log_raw_sha256} log_gz_sha256 ${stamp.log_gz_sha256}`);
  if (run.status !== 0) {
    failedPart = part;
    console.log(`gate-all: ${part} FAILED, first failure line: ${stamp.first_failure ?? '(none matched; read the log)'}`);
  }
}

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
