// Add or refresh an image ledger entry (computes the sha256 for you).
//   node scripts/ledger-image.mjs public/x.png --kind original-art --source "drawn by Ahmed" --licence proprietary-own --used-by "landing page" --added-by ahmed [--source-url URL] [--licence-evidence URL] [--status needs-review]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const file = args[0];
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
if (!file || !fs.existsSync(file)) { console.error('usage: node scripts/ledger-image.mjs <image path> --kind ... --source ... --licence ... --used-by ... --added-by ...'); process.exit(2); }
const ledgerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs/ledgers/images.json');
const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
const rel = file.split(path.sep).join('/');
const entry = {
  path: rel,
  sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  kind: opt('kind') ?? 'unknown', source: opt('source') ?? '', licence: opt('licence') ?? 'unknown',
  status: opt('status') ?? 'needs-review', usedBy: opt('used-by') ?? '', addedBy: opt('added-by') ?? '',
  ...(opt('source-url') ? { sourceUrl: opt('source-url') } : {}), ...(opt('licence-evidence') ? { licenceEvidence: opt('licence-evidence') } : {}),
  ...(opt('notes') ? { notes: opt('notes') } : {}),
};
const i = ledger.entries.findIndex((e) => e.path === rel);
if (i >= 0) ledger.entries[i] = { ...ledger.entries[i], ...entry }; else ledger.entries.push(entry);
ledger.entries.sort((a, b) => a.path.localeCompare(b.path));
fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n');
console.log(`ledger: ${i >= 0 ? 'updated' : 'added'} ${rel}`);
