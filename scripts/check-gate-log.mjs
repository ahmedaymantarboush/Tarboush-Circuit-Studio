#!/usr/bin/env node
// Verify that a sha a verdict was asked on has its own gate log, and that the log still hashes to what the summary recorded.
//
//   node scripts/check-gate-log.mjs <sha>
//
// Why: a follow-up commit was sent for a verdict with no gate of its own, and the reviewer had to point that out. A verdict is
// asked on a sha; this makes the missing log a failing command rather than a reviewer's catch.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS } from './gate-plan.mjs';

const asked = process.argv[2];
if (!asked) { console.error('check-gate-log: name a sha, e.g. node scripts/check-gate-log.mjs 9d0a1eac3'); process.exit(2); }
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
  console.error(`check-gate-log: no gate summary for ${want} at ${summaryPath}. A sha cannot be sent for a verdict until the gate has run on that sha itself.`);
  process.exit(1);
}
const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
let bad = 0;
for (const part of PARTS) {
  const stamp = (summary.parts ?? []).find((p) => p.part === part);
  if (!stamp) { console.error(`check-gate-log: ${part} has no stamp in ${summaryPath}`); bad++; continue; }
  const logPath = join(dir, stamp.log ?? `${part}.log`);
  const gzPath = `${logPath}.gz`;
  if (!existsSync(logPath)) { console.error(`check-gate-log: ${part} has a stamp naming ${stamp.log ?? `${part}.log`}, which is not there`); bad++; continue; }
  const rawOk = sha256(readFileSync(logPath)) === stamp.log_raw_sha256;
  const gzOk = !stamp.log_gz_sha256 || (existsSync(gzPath) && sha256(readFileSync(gzPath)) === stamp.log_gz_sha256);
  const headOk = (readFileSync(logPath, 'utf8').split('\n')[0] ?? '').includes(`sha=${summary.sha}`);
  if (!rawOk || !gzOk || !headOk) { console.error(`check-gate-log: ${part} log does not match its stamp (raw ${rawOk ? 'ok' : 'CHANGED'}, gz ${gzOk ? 'ok' : 'CHANGED'}, head names the sha: ${headOk ? 'yes' : 'NO'})`); bad++; continue; }
  console.log(`check-gate-log: ${part} rc=${stamp.rc} ${stamp.secs}s ${stamp.counts ?? ''} ${stamp.log ?? ''} raw ${stamp.log_raw_sha256.slice(0, 12)} gz ${(stamp.log_gz_sha256 ?? '').slice(0, 12)}`);
  if (stamp.rc !== 0) bad++;
}
if (bad) { console.error(`check-gate-log: ${want} is NOT a clean gate: ${bad} problem(s) above`); process.exit(1); }
console.log(`check-gate-log: ${want} has a green four-part gate, driver ${summary.driver_sha256.slice(0, 12)}, tree after ${summary.tree_after}`);
