// Dependency-free lint. Fails on things that must never reach a commit.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN = ['src', 'server', 'scripts', 'desktop', 'mobile', 'public', 'spikes'];
const SKIP = new Set(['node_modules', 'dist', 'release', '.cache', 'build', '.esp32sim-src']);
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|css|html|md|svg|webmanifest)$/;
const problems = [];

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

const rules = [
  { id: 'secret', re: /(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{32,}|-----BEGIN (RSA |EC )?PRIVATE KEY-----)/, msg: 'looks like a committed secret' },
  { id: 'conflict', re: /^(<<<<<<<|>>>>>>>)( |$)|^=======\s*$/m, msg: 'merge conflict marker' },
  { id: 'debugger', re: /^\s*debugger;?\s*$/m, msg: 'debugger statement', only: /\.(ts|tsx|js|mjs)$/ },
  { id: 'test-only', re: /\b(it|test|describe)\.only\(/, msg: '.only left in a test (skips the rest of the suite)', only: /\.(ts|tsx)$/ },
  // Licence rule: velxio is AGPL. Idea reference only, never code. Docs/ledgers may name it; source may not.
  { id: 'agpl-source', re: /velxio/i, msg: 'AGPL project name in source (idea reference only, no code)', only: /\.(ts|tsx|js|mjs|cjs|css)$/, skipPath: /^scripts[\\/]lint\.mjs$/ },
];

for (const top of SCAN) {
  const dir = path.join(root, top);
  if (!fs.existsSync(dir)) continue;
  for (const file of walk(dir)) {
    if (!TEXT.test(file)) continue;
    const rel = path.relative(root, file);
    if (/package-lock\.json$/.test(rel)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const r of rules) {
      if (r.only && !r.only.test(rel)) continue;
      if (r.skipPath && r.skipPath.test(rel)) continue;
      const m = r.re.exec(text);
      if (m) problems.push(`${rel}: [${r.id}] ${r.msg}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\nlint: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log('lint: clean');
