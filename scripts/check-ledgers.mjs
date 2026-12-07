// Validates docs/ledgers/*.json and docs/validation/*.md. Run by `npm run gate`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { validateKnownGaps } from './known-gaps.mjs';
import { validateCitedLines } from './known-gaps-lines.mjs';
import { findDuplicateKeys } from './json-dupkeys.mjs';
import { externalToolShipmentErrors, SHIPMENT_SCAN_GAPS } from './external-tool-shipping.mjs';
import { DEFAULT_CACHE_DIR } from './xtensa-toolchain.mjs';

import { repoRoot as root } from './repo-root.mjs';
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const errors = [];
const err = (m) => errors.push(m);
// a repeated key inside one object (a lost "}, {" between entries) is silently dropped by JSON.parse
for (const f of fs.readdirSync(path.join(root, 'docs/ledgers')).filter((x) => x.endsWith('.json'))) for (const m of findDuplicateKeys(fs.readFileSync(path.join(root, 'docs/ledgers', f), 'utf8'))) err(`docs/ledgers/${f}: ${m}`);

export const ACCURACY = ['vendor-model', 'generic-model', 'ideal', 'visual-only'];
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|ico|icns|avif)$/i;
const IMAGE_DIRS = ['public', 'desktop/build', 'src/assets', 'docs/images'];
const PHOTO_KINDS = ['original-art', 'generated', 'real-photo', 'third-party-asset', 'unknown'];
const IMAGE_STATUS = ['cleared', 'needs-review', 'blocked', 'replace'];

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

// ---- image ledger ----
const images = read('docs/ledgers/images.json');
const byPath = new Map();
for (const e of images.entries ?? []) {
  const where = `images.json ${e.path ?? '(no path)'}`;
  for (const k of ['path', 'sha256', 'kind', 'source', 'licence', 'status', 'usedBy', 'addedBy']) if (e[k] === undefined || e[k] === '') err(`${where}: missing "${k}"`);
  if (!PHOTO_KINDS.includes(e.kind)) err(`${where}: kind must be one of ${PHOTO_KINDS.join(', ')}`);
  if (!IMAGE_STATUS.includes(e.status)) err(`${where}: status must be one of ${IMAGE_STATUS.join(', ')}`);
  if (e.kind === 'real-photo' && !(e.sourceUrl && e.licence && e.licence !== 'unknown')) err(`${where}: a real photo needs sourceUrl and a known licence`);
  if (e.kind === 'real-photo' && e.status === 'cleared' && !e.licenceEvidence) err(`${where}: cleared real photo needs licenceEvidence`);
  if (e.status === 'cleared' && (e.kind === 'unknown' || e.licence === 'unknown')) err(`${where}: an image of unknown origin or licence cannot be cleared`);
  if (byPath.has(e.path)) err(`${where}: duplicate entry`);
  byPath.set(e.path, e);
  const abs = path.join(root, e.path ?? '');
  if (!fs.existsSync(abs)) err(`${where}: file does not exist (remove or update the entry)`);
  else if (e.sha256 && sha256(abs) !== e.sha256) err(`${where}: sha256 differs from the file (file changed, re-review and update the ledger)`);
}
for (const d of IMAGE_DIRS) for (const f of walk(path.join(root, d))) {
  if (!IMAGE_EXT.test(f)) continue;
  const rel = path.relative(root, f).split(path.sep).join('/');
  if (!byPath.has(rel)) err(`image ${rel} is not in docs/ledgers/images.json`);
}

// ---- source / licence ledger ----
const src = read('docs/ledgers/sources.json');
const ALLOWED = ['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'CC0-1.0', 'Unlicense', 'MPL-2.0', 'CC-BY-4.0', 'proprietary-own'];
const USE = ['dependency', 'code-copied', 'idea-reference-only', 'external-tool', 'datasheet', 'data', 'font', 'other'];
const names = new Set();
for (const e of src.entries ?? []) {
  const where = `sources.json ${e.name ?? '(no name)'}`;
  for (const k of ['name', 'url', 'licence', 'use', 'allowedInRepo', 'notes']) if (e[k] === undefined || e[k] === '') err(`${where}: missing "${k}"`);
  if (!USE.includes(e.use)) err(`${where}: use must be one of ${USE.join(', ')}`);
  if (names.has(e.name)) err(`${where}: duplicate`);
  names.add(e.name);
  const copyleft = /AGPL|GPL|SSPL|BUSL|CC-BY-NC|proprietary(?!-own)|unknown/i.test(e.licence ?? '');
  // "external-tool" is a third-party binary we download, verify and invoke, never vendored: a GPL compiler qualifies.
  if (copyleft && e.use !== 'idea-reference-only' && e.use !== 'external-tool') err(`${where}: licence ${e.licence} may only be used as idea-reference-only or external-tool, never dependency or copied code`);
  if (e.use === 'external-tool') {
    if (e.allowedInRepo !== false) err(`${where}: external-tool must have allowedInRepo=false (a downloaded binary is never vendored into the repo)`);
    if (!/[0-9a-f]{64}/i.test(e.notes ?? '')) err(`${where}: external-tool must carry the pinned sha256 in its notes`);
    if (!/\binvoked\b/i.test(e.notes ?? '')) err(`${where}: external-tool must say it is invoked as a separate process`);
    if (!/never[^.]*\b(linked|vendored|bundled|shipped)\b/i.test(e.notes ?? '')) err(`${where}: external-tool must state that it is never linked, vendored, bundled or shipped`);
    if (e.authority === undefined || String(e.authority).trim() === '') err(`${where}: external-tool must cite the authority for its download; the class is not a general permission`);
  }
  if (e.use === 'idea-reference-only' && e.allowedInRepo !== false) err(`${where}: idea-reference-only sources must have allowedInRepo=false`);
  if (!copyleft && !ALLOWED.includes(e.licence) && e.use !== 'idea-reference-only') err(`${where}: licence ${e.licence} not on the allowed list (${ALLOWED.join(', ')}); review it first`);
}
// nothing shipped may reach a downloaded external tool: this is the condition that keeps the class from being a hole
for (const m of externalToolShipmentErrors({ root, entries: src.entries, cacheDirs: [DEFAULT_CACHE_DIR], markers: ['tars-toolchain', 'XTENSA_CACHE_DIR'] })) err(m);
if ((src.entries ?? []).some((e) => e.use === 'external-tool')) console.log(`note: the external-tool shipping scan is ${SHIPMENT_SCAN_GAPS}`);

// every runtime dependency must be in the ledger
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const dep of Object.keys(pkg.dependencies ?? {})) if (!names.has(dep)) err(`dependency "${dep}" is not in docs/ledgers/sources.json`);

// ---- known gaps ----
const gaps = read('docs/ledgers/known-gaps.json');
// Evidence resolution. Tests run this script against a COPY of the files it reads (tests/helpers/repoFixture.ts), and that copy
// holds docs, engines, parts and assets but not src/ or scripts/. A ledger row may rightly cite the code it describes (src/...,
// scripts/...), so a path that is not in the copy is looked up in the real repository the script itself lives in. The ledgers and
// docs the tests mutate stay resolved ONLY against the copy, so a test that deletes a docs file still sees it missing. The other
// choice, copying src/ into every fixture, costs a large copy per test and still breaks the next time a row cites a new top-level
// folder; pointing rows at docs files instead would teach people to cite the notes rather than the code. Guarded by
// src/__tests__/ledgerEvidenceResolution.test.ts.
const scriptRepo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Only code the repo tracks may be borrowed from the real repo: untracked or machine-local paths (node_modules, .git, vendored engines)
// would pass here and fail on a clean checkout. TARBOUSH_REPO_ROOT makes this script run on any tree; the fallback then reads the
// checker's own repo, which is intended only for the test fixture copy.
let trackedCode = null;
const isTrackedCode = (rel) => {
  if (trackedCode === null) {
    try { trackedCode = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: scriptRepo, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean)); } catch { trackedCode = new Set(); }
  }
  return trackedCode.has(rel);
};
// The check is an existence check on a name, not proof: it does not pin content, a commit or a hash, so it guards against honest
// mistakes (a typo, a deleted note) and nothing more. A spelled-out path is normalised first so "./docs/x" cannot dodge the docs/ rule,
// and absolute paths, "..", and drive letters are refused so evidence cannot point outside the tree. Known edge: "." and "src/" pass in the
// real tree, but a directory fails in a copy because ls-files lists files only. Rows cite files today.
const evidenceExists = (raw) => {
  const rel = path.posix.normalize(String(raw).replace(/\\/g, '/'));
  if (path.posix.isAbsolute(rel) || rel === '..' || rel.startsWith('../') || /^[A-Za-z]:/.test(rel)) return false;
  if (fs.existsSync(path.join(root, rel))) return true;
  // Any tracked path the copy does not hold is looked up in the real repo, except docs/: the ledgers and docs the tests mutate
  // stay resolved only against the copy, so a test that deletes a docs file still sees it missing. The repo's own tracked file
  // list is the allowlist, so an untracked or machine-local path is still refused and a path that exists nowhere still fails.
  return root !== scriptRepo && !/^docs\//.test(rel) && isTrackedCode(rel) && fs.existsSync(path.join(scriptRepo, rel));
};
for (const m of validateKnownGaps(gaps, { exists: evidenceExists })) err(m);

// A row that cites a line number is citing a snapshot. Read the cited line and compare it with the text quoted beside the
// number, so a number that went stale when something landed above it fails here instead of being corrected by hand again.
// A commit-qualified number is read from that commit; a fixture copy has no history of its own, so it falls back to the repo
// the script lives in, the same way evidence paths do above.
// A row may cite a path relative to the engine or a bare file name; resolve it to one tracked file so the citation can be
// read. Exact path first, then a unique suffix - and a suffix that matches two files is left unresolved rather than guessed.
let trackedCache = null;
const tracked = () => {
  if (trackedCache) return trackedCache;
  for (const base of [root, scriptRepo]) {
    try { trackedCache = execFileSync('git', ['-C', base, 'ls-files'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); break; } catch { /* next base */ }
  }
  return (trackedCache ??= []);
};
const resolveCited = (p) => {
  if (fs.existsSync(path.join(root, p))) return p;
  const hits = tracked().filter((t) => t === p || t.endsWith('/' + p));
  return hits.length === 1 ? hits[0] : null;
};
const fileLines = (base, p) => { const r = resolveCited(p); if (!r) return null; try { return fs.readFileSync(path.join(base, r), 'utf8').split(/\r?\n/); } catch { return null; } };
const readLine = (p, n) => { const l = fileLines(root, p); return l && l[n - 1] !== undefined ? l[n - 1] : null; };
const lineCount = (p) => { const l = fileLines(root, p); return l ? l.length : null; };
const readLineAtSha = (sha, p, n) => {
  const rel = resolveCited(p) ?? p;
  for (const base of [root, scriptRepo]) {
    try {
      const l = execFileSync('git', ['-C', base, 'show', `${sha}:${rel}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/);
      return l[n - 1] ?? null;
    } catch { /* try the next base */ }
  }
  return null;
};
// Whether a cited commit exists here at all: a commit this clone does not hold is a hole in the check (unchecked), while a
// commit it does hold whose line cannot be read is a wrong citation (a failure). Without this the two collapse into one.
const hasCommit = (sha) => [root, scriptRepo].some((base) => {
  try { execFileSync('git', ['-C', base, 'cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore' }); return true; } catch { return false; }
});
const hasFileAtSha = (sha, p) => {
  const rel = resolveCited(p) ?? p;
  return [root, scriptRepo].some((base) => {
    try { execFileSync('git', ['-C', base, 'cat-file', '-e', `${sha}:${rel}`], { stdio: 'ignore' }); return true; } catch { return false; }
  });
};
const citedErrors = validateCitedLines(gaps, { readLine, readLineAtSha, lineCount, hasCommit, hasFileAtSha });
for (const m of citedErrors) err(m);
// An unchecked citation is a hole in the check, and a silent hole grows: print how many there are, and name them when there
// are few enough to read, so a reader can tell one engine-internal row from forty.
const unchecked = citedErrors.unchecked ?? [];
const notCompared = citedErrors.notCompared ?? [];
const bare = citedErrors.bare ?? [];
const notCounted = citedErrors.notCounted ?? [];
// Every way a citation can go unchecked is counted: a path or commit this tree does not hold, a quote that is a program's
// output rather than source, a citation with no quote beside it, and a number already counted as part of a path:NNN. A silent
// skip grows, so all four numbers print, with the rows named while the total is small.
const skips = [...unchecked, ...notCompared, ...bare, ...notCounted];
if (skips.length > 0) {
  const named = skips.length <= 8 ? ': ' + skips.join('; ') : '';
  console.log(
    `note: ${unchecked.length} cited line(s) unchecked (path or commit not in this clone), ${notCompared.length} not compared ` +
      `(quote beside them is not source-like), ${bare.length} bare (no quote beside them, line count only), ` +
      `${notCounted.length} not counted (a number with no file named before it)${named}`,
  );
}

// ---- validation cards ----
const REQUIRED = ['Part', 'Accuracy label', 'Sources', 'Model', 'Test cases', 'Known limits', 'Status'];
// Part cards live in docs/validation; board (MCU) cards live in docs/validation/boards (catalogAudit only knows component kinds).
const vdirs = [path.join(root, 'docs/validation'), path.join(root, 'docs/validation/boards')];
for (const [vdir, f] of vdirs.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).map((x) => [d, x]) : []))) {
  if (!f.endsWith('.md') || ['TEMPLATE.md', 'README.md'].includes(f)) continue;
  const text = fs.readFileSync(path.join(vdir, f), 'utf8');
  for (const h of REQUIRED) if (!new RegExp(`^## ${h}\\b`, 'm').test(text)) err(`docs/validation/${path.relative(path.join(root, "docs/validation"), path.join(vdir, f))}: missing "## ${h}" section`);
  const m = /^## Accuracy label\s*\n+\s*`?([a-z-]+)`?/m.exec(text);
  if (!m || !ACCURACY.includes(m[1])) err(`docs/validation/${path.relative(path.join(root, "docs/validation"), path.join(vdir, f))}: Accuracy label must be one of ${ACCURACY.join(' / ')}`);
  if (m && m[1] === 'vendor-model' && !/\.(lib|mod|cir|sp|sub)\b|vendor/i.test((/^## Sources[\s\S]*?(?=^## )/m.exec(text) ?? [''])[0])) err(`docs/validation/${path.relative(path.join(root, "docs/validation"), path.join(vdir, f))}: vendor-model needs a vendor model file/source in Sources`);
  if (/PLACEHOLDER|TODO/.test(text)) err(`docs/validation/${path.relative(path.join(root, "docs/validation"), path.join(vdir, f))}: unfinished (TODO/PLACEHOLDER)`);
}

if (errors.length) { console.error(errors.map((e) => `- ${e}`).join('\n')); console.error(`\nledgers: ${errors.length} problem(s)`); process.exit(1); }
console.log(`ledgers: ok (${images.entries.length} images, ${src.entries.length} sources, ${gaps.entries.length} known gaps)`);
