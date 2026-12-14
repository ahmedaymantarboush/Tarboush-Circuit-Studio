#!/usr/bin/env node
// Verify that a sha a verdict was asked on has its own gate log, and that every run of every part still hashes to its stamp.
//
//   node scripts/check-gate-log.mjs <sha>
//
// Why: a follow-up commit was sent for a verdict with no gate of its own, and the reviewer had to point that out. A verdict is
// asked on a sha; this makes the missing log a failing command rather than a reviewer's catch.
//
// Every run is read from the stamps on disk, not from summary.json. summary.json describes one invocation and can only ever name
// one run per part, so a checker that read it alone could never see an earlier run, let alone verify it: a red run 1 followed by
// a green run 2 would pass while the red log was never opened. The stamps are the per-run record, one file per run, so this walks
// them, verifies each run's log (raw and gzipped) and its head line, reports every run, and takes the verdict from the latest run
// of each part. summary.json is still read, as a cross-check on which run was latest and on the tree state it recorded.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative as pathRelative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS } from './gate-plan.mjs';
import { parseShaArg, printLogPath, readPrintLog } from './gate-print-log.mjs';
import { stampName, stampPathFor } from './gate-run-names.mjs';

// Both invocation forms, because both get typed: the positional one is the documented form and --sha was passed often enough
// that a checker run was once reported as a failure of the sha rather than of the flag. The parsing lives in gate-print-log.mjs
// so a case can hold the equivalence rather than a person having observed it once.
const parsed = parseShaArg(process.argv.slice(2));
if (parsed.error) { console.error(`check-gate-log: ${parsed.error}`); process.exit(2); }
const asked = parsed.sha;
const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
// The driver writes its logs under the full sha, and a reviewer types an abbreviation. Resolving it here is the difference
// between this command working and it reporting "no gate summary" for a gate that is sitting on disk: the first version took
// the argument as given, so `check-gate-log.mjs 1983abda4` could not find the log the driver had just written for it.
const resolved = spawnSync('git', ['-C', pkgRoot, 'rev-parse', '--verify', '--quiet', `${asked}^{commit}`], { encoding: 'utf8' });
if (resolved.status !== 0) { console.error(`check-gate-log: "${asked}" is not a commit in this tree`); process.exit(2); }
const want = resolved.stdout.trim();
const dir = join(pkgRoot, '.cache', 'gate', want);
const summaryPath = join(dir, 'summary.json');
if (!existsSync(summaryPath)) {
  const body = readPrintLog(pkgRoot, want);
  if (body !== null) {
    console.error(`check-gate-log: ${want} has a printing run only (${pathRelative(pkgRoot, printLogPath(pkgRoot, want))}, sha256 ${createHash('sha256').update(body).digest('hex')}), not a per-part gate.`);
    console.error('  A printing run writes no per-part logs and no stamps, so nothing here can be re-read the way a verdict needs: run npm run gate:all -- --sha <sha>.');
    process.exit(1);
  }
  console.error(`check-gate-log: no gate summary for ${want} at ${summaryPath}. A sha cannot be sent for a verdict until the gate has run on that sha itself.`);
  process.exit(1);
}
const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

// Run N's stamp is <part>.stamp.runN.json, run 1 included. A gate directory written before 2026-12-14 names run 1
// <part>.stamp.json instead, and a check on an old sha has to keep reading those, so run 1 falls back to the old name.
const takenIn = (f) => existsSync(join(dir, f));
const stampFor = (part, run) => join(dir, stampPathFor(part, run, takenIn));

// Every stamp file on disk for a part, in run order.
const stampsOnDisk = (part) => {
  const found = [];
  for (let n = 1; n < 100; n++) {
    const path = stampFor(part, n);
    if (existsSync(path)) found.push({ run: n, path });
  }
  return found;
};

let bad = 0;
let verifiedRuns = 0;
for (const part of PARTS) {
  const found = stampsOnDisk(part);
  if (found.length === 0) {
    // A part that never ran has a summary entry and no stamp, so "no stamp on disk" alone reads as lost evidence. Say which of the
    // two it is: skipped in the summary (and why), or missing from both.
    const inSummaryOnly = (summary.parts ?? []).find((p) => p.part === part);
    if (inSummaryOnly && inSummaryOnly.rc === 'skipped') {
      const because = inSummaryOnly.skipped_because ? ` (${inSummaryOnly.skipped_because} failed)` : '';
      console.log(`check-gate-log: ${part} has no stamp on disk because summary.json records it as skipped${because}, so it never ran`);
    } else if (inSummaryOnly) {
      console.error(`check-gate-log: ${part} is in summary.json with rc=${inSummaryOnly.rc} but has no stamp on disk, so its run cannot be verified`);
      bad++;
    } else {
      console.error(`check-gate-log: ${part} has no stamp on disk in ${dir} and no entry in summary.json`);
      bad++;
    }
    continue;
  }
  for (const { run, path } of found) {
    const stamp = JSON.parse(readFileSync(path, 'utf8'));
    // A part that never ran has no log, and its stamp says so with log: null. Saying "names unit-2.log, which is not there"
    // reads as a lost log rather than a part that never ran, which is what the earlier version did.
    const named = stamp.log ?? null;
    if (!named) {
      console.log(`check-gate-log: ${part} run ${run} has a stamp with no log named (rc=${stamp.rc}), so there is nothing to verify`);
      if (stamp.rc === 0) { console.error(`check-gate-log: ${part} run ${run} claims rc=0 with no log to show for it`); bad++; }
      continue;
    }
    const logPath = join(dir, named);
    if (!existsSync(logPath)) { console.error(`check-gate-log: ${part} run ${run} names ${named}, which is not there`); bad++; continue; }
    const gzPath = `${logPath}.gz`;
    const rawOk = sha256(readFileSync(logPath)) === stamp.log_raw_sha256;
    const gzOk = !stamp.log_gz_sha256 || (existsSync(gzPath) && sha256(readFileSync(gzPath)) === stamp.log_gz_sha256);
    const headOk = (readFileSync(logPath, 'utf8').split('\n')[0] ?? '').includes(`sha=${summary.sha}`);
    if (!rawOk || !gzOk || !headOk) {
      console.error(`check-gate-log: ${part} run ${run} (${named}) does not match its stamp (raw ${rawOk ? 'ok' : 'CHANGED'}, gz ${gzOk ? 'ok' : 'CHANGED'}, head names the sha: ${headOk ? 'yes' : 'NO'})`);
      bad++;
      continue;
    }
    verifiedRuns++;
    console.log(`check-gate-log: ${part} run ${run} rc=${stamp.rc} ${stamp.secs}s ${stamp.counts ?? ''} ${named} raw ${stamp.log_raw_sha256.slice(0, 12)} gz ${(stamp.log_gz_sha256 ?? '').slice(0, 12)}`);
  }
  const last = JSON.parse(readFileSync(found[found.length - 1].path, 'utf8'));
  const runsList = found.map(({ path }) => JSON.parse(readFileSync(path, 'utf8')));
  if (runsList.length > 1) console.log(`check-gate-log: ${part} has ${runsList.length} runs recorded: ${runsList.map((r) => `${r.run ?? 1}=${r.rc}`).join(', ')} (the last one decides)`);
  if (last.rc !== 0) { console.error(`check-gate-log: ${part}'s latest run (run ${last.run ?? 1}) is rc=${last.rc}`); bad++; }
  // Cross-check against the summary: it names the latest run it saw, and if that is not the latest stamp on disk the summary is
  // describing a different run from the one this verdict rests on.
  const inSummary = (summary.parts ?? []).find((p) => p.part === part);
  if (inSummary && typeof inSummary.run === 'number' && inSummary.run !== (last.run ?? 1)) {
    console.error(`check-gate-log: ${part}: summary.json names run ${inSummary.run} but the latest stamp on disk is run ${last.run ?? 1}`);
    bad++;
  } else if (inSummary && inSummary.run === null) {
    // A skipped entry from an earlier invocation has run null. Comparing that with a fallback of 1 invented a run number the summary
    // never claimed, so it is reported as what it is: the summary records a skip, and the disk holds a later run.
    const because = inSummary.skipped_because ? ` (${inSummary.skipped_because} failed)` : '';
    console.log(`check-gate-log: ${part}: summary.json records this part as skipped${because} with no run number, and the latest stamp on disk is run ${last.run ?? 1}`);
  }
}

// A log with no stamp beside it is an orphan: evidence of a run that nothing names, which is the class this branch exists to catch.
// It is a warning rather than a failure, because a gate can be green and still own a log whose stamp was deleted by hand.
const orphans = [];
for (const name of readdirSync(dir)) {
  const m = /^(static|unit-1|unit-2|engine)(?:\.run(\d+))?\.log$/.exec(name);
  if (!m) continue;
  const run = m[2] ? Number(m[2]) : 1;
  // A bare <part>.log is run 1 under the old naming, so the stamp that names it is <part>.stamp.json: the fallback above would
  // find a new static.stamp.run1.json and say nothing about a static.log that nothing names.
  const wanted = m[2] ? stampName(m[1], run) : `${m[1]}.stamp.json`;
  if (!existsSync(join(dir, wanted))) orphans.push(`${name} (no ${wanted})`);
}
if (orphans.length) console.error(`check-gate-log: WARNING ${orphans.length} log(s) in ${dir} have no stamp beside them, so nothing names the run they came from: ${orphans.join(', ')}`);

if (bad) { console.error(`check-gate-log: ${want} is NOT a clean gate: ${bad} problem(s) above`); process.exit(1); }
console.log(`check-gate-log: ${want} has a green four-part gate over ${verifiedRuns} verified run(s), driver ${summary.driver_sha256.slice(0, 12)}, tree after ${summary.tree_after}`);
