// For every src/parts/<kind>/ (folders starting with _ are examples/templates and are skipped):
// part.ts must exist, a validation card docs/validation/<kind>.md must exist, and the accuracy label
// in part.ts must equal the one in the card. Deep validation is done by the registry at load time (unit tests).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const partsDir = path.join(root, 'src/parts');
const errors = [];
for (const e of fs.readdirSync(partsDir, { withFileTypes: true })) {
  if (!e.isDirectory() || e.name.startsWith('_')) continue;
  const partFile = path.join(partsDir, e.name, 'part.ts');
  if (!fs.existsSync(partFile)) { errors.push(`src/parts/${e.name}: no part.ts`); continue; }
  const src = fs.readFileSync(partFile, 'utf8');
  const kind = /kind:\s*'([^']+)'/.exec(src)?.[1];
  if (kind !== e.name) errors.push(`src/parts/${e.name}/part.ts: kind "${kind}" must equal the folder name`);
  const acc = /accuracy:\s*'([^']+)'/.exec(src)?.[1];
  const cardPath = path.join(root, 'docs/validation', `${e.name}.md`);
  if (!fs.existsSync(cardPath)) { errors.push(`docs/validation/${e.name}.md missing (validation card)`); continue; }
  const card = fs.readFileSync(cardPath, 'utf8');
  const cardAcc = /## Accuracy label\s+`([^`]+)`/.exec(card)?.[1];
  if (!acc) errors.push(`src/parts/${e.name}/part.ts: no accuracy label`);
  else if (acc !== cardAcc) errors.push(`${e.name}: part.ts says "${acc}" but the validation card says "${cardAcc}"`);
}
if (errors.length) { console.error('check-parts failed:\n - ' + errors.join('\n - ')); process.exit(1); }
console.log('check-parts: ok');
