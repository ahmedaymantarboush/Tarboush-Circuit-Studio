// Local quality gate. No GitHub Actions: run `npm run gate` before every commit/PR.
//   npm run gate            all steps
//   npm run gate -- --fast  skip the production build
import { spawnSync } from 'node:child_process';
import { scrubGateEnv } from './gate-env.mjs';

scrubGateEnv(process.env); // before any step: see gate-env.mjs

// Tests must not leave files behind in the repo (parallel tests read the real tree). Compare the working tree before and after.
const porcelain = () => { const r = spawnSync('git', ['status', '--porcelain', '-uall'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout : null; };
const treeBefore = porcelain();

const fast = process.argv.includes('--fast');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const node = process.execPath;
const steps = [
  ['typecheck', npx, ['tsc', '-b']],
  ['lint', node, ['scripts/lint.mjs']],
  ['ledgers', node, ['scripts/check-ledgers.mjs']],
  ['known-gaps self-test', node, ['scripts/known-gaps.check.mjs']],
  ['parts', node, ['scripts/check-parts.mjs']],
  ['unit tests', npx, ['vitest', 'run', '--exclude', 'src/__tests__/golden/**', '--exclude', '**/node_modules/**']],
  ['golden circuits', npx, ['vitest', 'run', 'src/__tests__/golden']],
  ...(fast ? [] : [['build', npx, ['vite', 'build']]]),
];

const results = [];
for (const [name, cmd, args] of steps) {
  console.log(`\n=== gate: ${name} ===`);
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  results.push({ name, ok: r.status === 0, sec: ((Date.now() - t0) / 1000).toFixed(1) });
  if (r.status !== 0) break;
}
const treeAfter = porcelain();
if (treeBefore !== null && treeAfter !== null && treeBefore !== treeAfter && results.every((r) => r.ok)) {
  const before = new Set(treeBefore.split('\n')); const after = new Set(treeAfter.split('\n'));
  const added = treeAfter.split('\n').filter((l) => l && !before.has(l));
  const gone = treeBefore.split('\n').filter((l) => l && !after.has(l)).map((l) => `(was in the status before, gone now) ${l}`);
  console.error(`\nThe tests changed files in the repo (they must use a temp folder):\n${[...added, ...gone].join('\n')}`);
  results.push({ name: 'tree untouched by tests', ok: false, sec: '0.0' });
} else if (treeBefore !== null) results.push({ name: 'tree untouched by tests', ok: true, sec: '0.0' });
console.log('\n=== gate summary ===');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name} (${r.sec}s)`);
const failed = results.some((r) => !r.ok) || results.filter((r) => r.name !== 'tree untouched by tests').length < steps.length;
console.log(failed ? '\nGATE FAILED' : '\nGATE PASSED');
process.exit(failed ? 1 : 0);
