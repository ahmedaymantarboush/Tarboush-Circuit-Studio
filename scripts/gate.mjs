// Local quality gate. No GitHub Actions: run `npm run gate` before every commit/PR.
//   npm run gate            all steps
//   npm run gate -- --fast  skip the production build
import { spawnSync } from 'node:child_process';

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
console.log('\n=== gate summary ===');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name} (${r.sec}s)`);
const failed = results.some((r) => !r.ok) || results.length < steps.length;
console.log(failed ? '\nGATE FAILED' : '\nGATE PASSED');
process.exit(failed ? 1 : 0);
