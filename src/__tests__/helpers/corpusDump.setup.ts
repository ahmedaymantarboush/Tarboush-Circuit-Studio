// Corpus dump: what every test's engine printed, recorded so a language change can be diffed case by case across two builds.
// Inert unless CORPUS_DUMP_DIR points at a directory, so the ordinary gate and test runs are untouched.
//
// One JSON line per test, written by the worker that ran it, then merged and sorted by scripts/corpus-dump-merge.mjs so two runs of
// the same build produce identical files. Serial output and notices are separate fields because a change in notice wording is a real
// change and must not be lost inside a stdout blob.
import { execSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { SimulationEngine } from '../../simulation/simulationEngine';
import { dumpDirOutside } from './dumpDir';

// Refused when it points inside the repository: the gate's dump scan cannot see a dump under a path .gitignore covers, so the run
// that would write one stops here rather than leaving an artifact the guard is blind to. The root is the nearest directory above the
// working directory that carries .git, not the nearest package.json: desktop/, mobile/ and spikes/esp32sim/ each have their own
// package.json, so a package.json walk started inside one of them would call that directory the repository and let a dump land in the
// real tree. import.meta.url is not a file URL inside this setup, so the walk starts from the working directory vitest was given.
const packageRoot = (() => {
  const start = resolve(process.cwd());
  for (let d = start; ;) {
    if (existsSync(join(d, '.git'))) return d;
    const up = dirname(d);
    if (up === d) return start;
    d = up;
  }
})();
const dir = process.env.CORPUS_DUMP_DIR ? dumpDirOutside(packageRoot, process.env.CORPUS_DUMP_DIR) : undefined;

if (dir) {
  mkdirSync(dir, { recursive: true });
  // the build the dump describes, written here rather than read at merge time: a merge run later on a different checkout would
  // otherwise label an old dump with the new sha. dirty says whether the tree matched the sha at all.
  const git = (cmd: string): string => {
    try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
  };
  const sha = git('git rev-parse HEAD');
  const dirty = git('git status --porcelain') !== '';
  writeFileSync(join(dir, 'run.json'), JSON.stringify({ sha, dirty }) + '\n');
  const file = join(dir, `worker-${process.env.VITEST_WORKER_ID ?? process.env.VITEST_POOL_ID ?? '0'}.jsonl`);
  type Rec = { out: unknown; notices: string[] };
  let current: Array<{ rec: Rec }> = [];
  const seen = new WeakMap<object, Rec>();

  const slot = (engine: object): Rec => {
    let rec = seen.get(engine);
    if (!rec) {
      rec = { out: null, notices: [] };
      seen.set(engine, rec);
      current.push({ rec });
    }
    return rec;
  };

  const logs = SimulationEngine.prototype.getSerialLogs;
  SimulationEngine.prototype.getSerialLogs = function (this: object, ...args: never[]) {
    const r = (logs as any).apply(this, args) as Record<string, string>;
    // the log map is keyed by board id, which some tests generate, so only the printed text is kept, sorted: a dump that carried
    // random ids would differ between two runs of the same build and the diff would be noise
    slot(this).out = Object.keys(r ?? {}).map((k) => String(r[k])).sort();
    return r;
  };
  const events = SimulationEngine.prototype.getProtocolEvents;
  SimulationEngine.prototype.getProtocolEvents = function (this: object, ...args: never[]) {
    const r = (events as any).apply(this, args) as any[];
    slot(this).notices = r.map((x) => `${String(x.bus)}|${String(x.level ?? '')}|${String(x.detail ?? x.summary ?? '')}`);
    return r;
  };

  beforeEach(() => { current = []; });
  afterEach((ctx) => {
    if (!current.length) return;
    const name = String((ctx.task as any)?.name ?? '');
    const file2 = String((ctx.task as any)?.file?.name ?? '');
    const line = JSON.stringify({ file: file2, test: name, out: current.map((c) => c.rec.out), notices: current.flatMap((c) => c.rec.notices) });
    appendFileSync(file, line + '\n');
  });
}
