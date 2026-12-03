// The steps of the local gate. `npm run gate` runs all of them in one go (this is what CI should call).
// Parts:  npm run gate:static | gate:unit-1 | gate:unit-2 | gate:engine.  The first three are meant to fit a 2-minute limit each;
// the engine part is not (the first build of each crate is slow). Together the parts cover every step of the full gate exactly once
// (unit tests are split in two shards, the engine tests run one step per crate).
const win = process.platform === 'win32';
const npx = win ? 'npx.cmd' : 'npx';
const node = process.execPath;
const UNIT = ['vitest', 'run', '--exclude', 'src/__tests__/golden/**', '--exclude', '**/node_modules/**'];

export const PARTS = ['static', 'unit-1', 'unit-2', 'engine'];
// The engine's own Rust tests, one step per crate (gate.mjs runs all four even when one fails, and reports each). Needs the Rust toolchain.
export const ENGINE_CRATES = ['esp-periph', 'esp32s3', 'esp32c3', 'esp32'];
const engineSteps = () => ENGINE_CRATES.map((c) => [`engine tests: ${c}`, node, ['scripts/engine-cargo-test.mjs', c]]);

export function buildSteps({ fast = false, only } = {}) {
  const typecheck = ['typecheck', npx, ['tsc', '-b']];
  const checks = [
    ['lint', node, ['scripts/lint.mjs']],
    ['ledgers', node, ['scripts/check-ledgers.mjs']],
    ['known-gaps self-test', node, ['scripts/known-gaps.check.mjs']],
    ['parts', node, ['scripts/check-parts.mjs']],
  ];
  const golden = ['golden circuits', npx, ['vitest', 'run', 'src/__tests__/golden']];
  const build = fast ? [] : [['build', npx, ['vite', 'build']]];
  if (only === undefined) return [typecheck, ...checks, ['unit tests', npx, UNIT], ...engineSteps(), golden, ...build];
  if (only === 'static') return [typecheck, ...checks, golden, ...build];
  if (only === 'engine') return engineSteps();
  if (only === 'unit-1') return [['unit tests (shard 1 of 2)', npx, [...UNIT, '--shard=1/2']]];
  if (only === 'unit-2') return [['unit tests (shard 2 of 2)', npx, [...UNIT, '--shard=2/2']]];
  throw new Error(`unknown gate part "${only}" (use one of: ${PARTS.join(', ')})`);
}
