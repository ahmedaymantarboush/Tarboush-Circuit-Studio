// Reads the fuse wire state of a packed Electron binary and fails on ANY difference from desktop/fuses.cjs.
//   node scripts/check-fuses.mjs <path to the packed executable>
// Packed Linux build:  cd desktop && npx electron-builder --linux dir   then   node scripts/check-fuses.mjs release/desktop/linux-unpacked/<executable>
// A packed build on macOS and Windows has not been checked by this script until a person runs it there.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(path.join(root, 'desktop', 'package.json'));
const { readFuses, diffFuses, EXPECTED } = req('./fuses.cjs');
const binary = process.argv[2];
if (!binary) { console.error('usage: node scripts/check-fuses.mjs <packed executable>'); process.exit(2); }
const actual = await readFuses(binary);
for (const [name, v] of Object.entries(actual)) console.log(`${String(v === EXPECTED[name] ? 'ok  ' : 'DIFF')} ${name} = ${v}`);
const diffs = diffFuses(actual);
if (diffs.length) { console.error(`FUSES DIFFER (${diffs.length}):\n  ${diffs.join('\n  ')}`); process.exit(1); }
console.log('fuses: ok');
