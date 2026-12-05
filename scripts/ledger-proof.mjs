#!/usr/bin/env node
// Prove a ledger-branch resolution: resolved file against its base and the reviewed branch.
//
// usage: node scripts/ledger-proof.mjs BASE_SHA REVIEWED_SHA RESOLVED_SHA [path]
//
// Prints the three id sets and the assertion that must hold: no id that differs between
// base and reviewed may end up in the resolved file with a value other than the reviewed
// one, no reviewed row may be missing, and no row may appear from nowhere.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [base, reviewed, resolved] = process.argv.slice(2, 5);
const path = process.argv[5] ?? 'docs/ledgers/known-gaps.json';
if (!base || !reviewed || !resolved) {
  console.error('usage: node scripts/ledger-proof.mjs BASE_SHA REVIEWED_SHA RESOLVED_SHA [path]');
  process.exit(2);
}

function load(sha) {
  const text = execFileSync('git', ['show', `${sha}:${path}`], { encoding: 'utf8' });
  const map = new Map();
  for (const e of JSON.parse(text).entries) map.set(e.id, JSON.stringify(e));
  return map;
}

const b = load(base), r = load(reviewed), z = load(resolved);
const onlyBase = [...b.keys()].filter((i) => !r.has(i) && !z.has(i)).sort();
const addedByReviewed = [...r.keys()].filter((i) => !b.has(i)).sort();
const bothSame = [...r.keys()].filter((i) => b.has(i) && b.get(i) === r.get(i));
const differ = [...r.keys()].filter((i) => b.has(i) && b.get(i) !== r.get(i));
const picked = differ.filter((i) => z.has(i) && z.get(i) === r.get(i));
const notPicked = differ.filter((i) => !picked.includes(i));
const unexpected = [...z.keys()].filter((i) => !b.has(i) && !r.has(i)).sort();
const missing = [...r.keys()].filter((i) => !z.has(i)).sort();

console.log(`base=${base} reviewed=${reviewed} resolved=${resolved}`);
console.log(`entries base=${b.size} reviewed=${r.size} resolved=${z.size}`);
console.log(`only_in_base_kept=${onlyBase.length}`);
console.log(`added_by_reviewed=${addedByReviewed.length}`);
console.log(`in_both_identical=${bothSame.length}`);
console.log(`in_both_different=${differ.length} picked_reviewed=${picked.length} not_picked=${JSON.stringify(notPicked)}`);
console.log(`rows_in_resolved_not_from_either=${JSON.stringify(unexpected)}`);
console.log(`reviewed_rows_missing_from_resolved=${JSON.stringify(missing)}`);
const ok = notPicked.length === 0 && unexpected.length === 0 && missing.length === 0;
console.log(ok ? 'RESOLUTION OK' : 'RESOLUTION NEEDS A READ');
process.exit(ok ? 0 : 1);
