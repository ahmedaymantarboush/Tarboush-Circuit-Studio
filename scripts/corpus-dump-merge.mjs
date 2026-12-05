// Merge the per-worker corpus dump files into one sorted dump, so two builds can be diffed line by line.
// Usage: node scripts/corpus-dump-merge.mjs <dump-dir> [out-file] [--floor N] [--require-clean]
//
// The header carries the sha and the dirty flag the setup file wrote into run.json, and the suite's total test count read from the
// JSON reporter output the same run produced (--reporter=json --outputFile=<dir>/vitest.json). Nothing that varies between runs goes
// in: no timestamps, no paths, no worker ids. Two runs of the same build must produce byte-identical output.
//
// A dump below the case floor is refused rather than written: a run that covered a third of the suite must not look like a complete
// one. The floor is a third of the cases a full run produces, well below it, so only a partial run trips it.
//
// Two more refusals, because a header alone is not a check: a run.json with an empty sha (the setup writes one when git itself fails,
// so a source export would otherwise look like a baseline with no sha) is refused, and with --require-clean a run that recorded any
// failed test is refused, because a failing run is not a baseline.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const positional = [];
let floor = 3000;
let requireClean = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--floor') { floor = Number(argv[++i]); continue; }
  if (argv[i] === '--require-clean') { requireClean = true; continue; }
  if (argv[i].startsWith('--')) continue;
  positional.push(argv[i]);
}
const dir = positional[0];
const out = positional[1] ?? (dir ? join(dir, 'dump.json') : undefined);
if (!dir || !out || !Number.isFinite(floor)) {
  console.error('usage: node scripts/corpus-dump-merge.mjs <dump-dir> [out-file] [--floor N] [--require-clean]');
  process.exit(2);
}

let run;
try {
  run = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'));
} catch {
  console.error(`no run.json in ${dir}: the dump does not say which sha it describes, so it is not a baseline. Re-run the suite with CORPUS_DUMP_DIR set.`);
  process.exit(3);
}
if (typeof run.sha !== 'string' || run.sha.trim() === '') {
  console.error(`refusing to write ${out}: run.json in ${dir} has an empty sha. The setup file writes one when git itself fails, so this dump cannot say which tree it describes and is not a baseline.`);
  process.exit(3);
}
let total = null;
let failed = null;
try {
  const report = JSON.parse(readFileSync(join(dir, 'vitest.json'), 'utf8'));
  total = report.numTotalTests ?? null;
  failed = report.numFailedTests ?? null;
} catch {
  console.error(`no vitest.json in ${dir}: the header cannot carry the total test count, and a dump without it cannot show what it covered. Add --reporter=json --outputFile=${join(dir, 'vitest.json')} to the run.`);
  process.exit(3);
}

const records = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()) {
  for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    records.push({ file: r.file, test: r.test, out: r.out, notices: r.notices });
  }
}
records.sort((a, b) => (a.file === b.file ? (a.test < b.test ? -1 : a.test > b.test ? 1 : 0) : a.file < b.file ? -1 : 1));
if (records.length < floor) {
  console.error(`refusing to write ${out}: ${records.length} cases is below the floor of ${floor}. A dump that covers part of the suite must not look like a complete one.`);
  process.exit(4);
}
if (requireClean && failed !== 0) {
  console.error(failed === null
    ? `refusing to write ${out}: vitest.json in ${dir} does not record numFailedTests, so this dump cannot show that the run was clean. A missing count is not a clean run.`
    : `refusing to write ${out}: the run recorded ${failed} failed test${failed === 1 ? '' : 's'}. A failing run is not a baseline; fix the failures or drop --require-clean and do not call the result a baseline.`);
  process.exit(4);
}
const body = records.map((r) => JSON.stringify(r));
const header = { schema: 2, sha: run.sha, dirty: run.dirty === true, totalTests: total, failedTests: failed, cases: records.length };
writeFileSync(out, JSON.stringify(header) + '\n' + body.join('\n') + (body.length ? '\n' : ''));
console.log(`corpus dump: ${records.length} of ${total} tests from ${dir} -> ${out} (sha ${run.sha}${header.dirty ? ', DIRTY TREE' : ''}${failed ? `, ${failed} failed` : ''})`);
