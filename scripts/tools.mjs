// npm run tools                       -> table of resolved third-party tools
// npm run tools -- set <id> <path>    -> pin a tool to a specific executable
// npm run tools -- unset <id>         -> go back to auto-detect
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTools, setOverride } from '../server/tools.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, id, value] = process.argv.slice(2);
try {
  if (cmd === 'set') setOverride(root, id, value);
  else if (cmd === 'unset') setOverride(root, id, null);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
for (const t of await listTools(root)) {
  console.log(`${t.path ? '✔' : '✘'} ${t.id.padEnd(18)} ${(t.source ?? '').padEnd(9)} ${t.path ?? '—'}${t.version ? `  (${t.version})` : ''}`);
}
