// Merge the per-worker corpus dump files into one sorted dump, so two builds can be diffed line by line.
// Usage: node scripts/corpus-dump-merge.mjs <dump-dir> [out-file]
// The header carries the sha and the build id and nothing that varies between runs: no timestamps, no paths, no worker ids. Two runs
// of the same build must produce byte-identical output, and a diff between builds then means only what the code changed.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const out = process.argv[3] ?? join(dir, 'dump.json');
if (!dir) {
  console.error('usage: node scripts/corpus-dump-merge.mjs <dump-dir> [out-file]');
  process.exit(2);
}
const sha = process.env.CORPUS_DUMP_SHA ?? execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
const buildId = process.env.CORPUS_BUILD_ID ?? sha.slice(0, 12);
const records = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()) {
  for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    records.push({ file: r.file, test: r.test, out: r.out, notices: r.notices });
  }
}
records.sort((a, b) => (a.file === b.file ? (a.test < b.test ? -1 : a.test > b.test ? 1 : 0) : a.file < b.file ? -1 : 1));
const body = records.map((r) => JSON.stringify(r));
writeFileSync(out, JSON.stringify({ schema: 1, sha, buildId, cases: records.length }) + '\n' + body.join('\n') + (body.length ? '\n' : ''));
console.log(`corpus dump: ${records.length} cases from ${dir} -> ${out} (sha ${sha}, build ${buildId})`);
