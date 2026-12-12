#!/usr/bin/env node
// Mutation runner. Apply a patch, run the test files it should redden, print the failing test names, revert.
//
//   node scripts/mutate.mjs --patch mutants/range-29.diff --tests src/__tests__/mpyPin.test.ts
//   node scripts/mutate.mjs --patch m.diff --tests src/__tests__/a.test.ts,src/__tests__/b.test.ts --label "range 29"
//
// Why this exists: every defect B found in the rp2 pin-set work was a case that stayed green under a mutation, and each one was
// found by hand-editing the same few lines and watching which case moved. This makes that one command, and it answers the two
// questions a mutation has to answer to be worth anything: which cases failed (so a mutation that reddens everything, or the
// wrong thing, is visible), and whether the tree came back exactly as it was (so a survivor cannot be a revert that failed).
//
// Exit status: 0 when the mutation was caught (at least one test failed), 1 when it survived (no test failed), 2 when the run
// itself was wrong: dirty tree, a patch that does not apply, a patch that could not be reverted, or no test file named.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : args[args.indexOf(hit) + 1];
};
const patchArg = opt('patch');
const testsArg = opt('tests');
const label = opt('label');
const timeout = Number(opt('timeout') ?? 900) * 1000;

if (!patchArg || !testsArg) {
  console.error('mutate: need --patch <file.diff> and --tests <file[,file...]>; run with no arguments for this message');
  process.exit(2);
}
const patch = resolve(patchArg);
if (!existsSync(patch)) { console.error(`mutate: no patch at ${patch}`); process.exit(2); }
const tests = testsArg.split(',').map((t) => t.trim()).filter(Boolean);
if (tests.length === 0) { console.error('mutate: --tests named no test file'); process.exit(2); }
for (const t of tests) if (!existsSync(t)) { console.error(`mutate: no test file at ${t}`); process.exit(2); }

const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });
const status = () => (git('status', '--porcelain', '-uall').stdout ?? '').trim();

const before = status();
if (before !== '') {
  console.error(`mutate: the tree is not clean, so a revert cannot be proven and a survivor would be unreadable:\n${before}`);
  process.exit(2);
}

const check = git('apply', '--check', patch);
if (check.status !== 0) {
  console.error(`mutate: the patch does not apply to this tree:\n${check.stderr.trim()}`);
  process.exit(2);
}
// The files the patch touches, so the revert can be verified by name as well as by a clean status.
const numstat = git('apply', '--numstat', patch).stdout.trim().split('\n').filter(Boolean);
const touched = numstat.map((l) => l.split('\t')[2]).filter(Boolean);

const applied = git('apply', patch);
if (applied.status !== 0) {
  console.error(`mutate: git apply failed after --check passed:\n${applied.stderr.trim()}`);
  process.exit(2);
}

let run;
try {
  run = spawnSync('npx', ['vitest', 'run', ...tests], {
    encoding: 'utf8',
    timeout,
    env: { ...process.env, ESP32SIM_REQUIRED: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
} finally {
  const reverted = git('apply', '-R', patch);
  const after = status();
  if (reverted.status !== 0 || after !== '') {
    // A revert that did not restore the tree is the one outcome that must never pass quietly: the next run would judge a tree
    // that already carries the mutation. Name the files and stop.
    console.error(`mutate: THE TREE WAS NOT RESTORED after ${label ?? patch}. git apply -R exited ${reverted.status}; git status:\n${after}`);
    console.error(`mutate: files the patch touched: ${touched.join(', ') || '(unknown)'}`);
    process.exit(2);
  }
}

const out = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
// Vitest's default reporter names a failing case as "× <describe> > <name> <ms>ms"; the json reporter is not used here because the
// log a human reads is the one this prints.
const failed = [...out.matchAll(/^\s*×\s+(.+?)\s+\d+ms\s*$/gm)].map((m) => m[1].trim());
const summary = (out.match(/^\s*Tests\s+(.+)$/m) ?? [, '(no Tests line in the output)'])[1].trim();
// Vitest prints "Tests  no tests" when a file cannot even load, so a mutation that breaks the build would otherwise read as a
// survivor with no case seeing it. Only a run that reported a number counts as a run.
const ranAny = /^\s*Tests\s+\d/m.test(out);

console.log(`mutate: ${label ?? patch}`);
console.log(`mutate: touched ${touched.join(', ') || '(none reported)'}`);
console.log(`mutate: vitest rc=${run.status} ${summary}`);
if (failed.length) for (const f of failed) console.log(`mutate: FAILED ${f}`);

if (!ranAny) {
  console.error('mutate: the run produced no test counts at all (vitest prints "Tests  no tests" when a file cannot load), so "no test failed" would be a guess about a run that did not happen: this is exit 2, not a survivor');
  process.exit(2);
}
if (failed.length === 0) {
  console.log('mutate: SURVIVED, no case saw the mutation');
  process.exit(1);
}
console.log(`mutate: CAUGHT by ${failed.length} case(s); the tree is back to ${before === '' ? 'clean' : 'its previous state'}`);
process.exit(0);
