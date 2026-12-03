// The condition that keeps "external-tool" from becoming a hole: a tool we download to a cache outside the repo is run
// on a build host, never handed to a user. Nothing under desktop build.files or extraResources, and nothing inside the
// dist or release trees, may reference the cache directory or an external tool's files. Run by scripts/check-ledgers.mjs.
import fs from 'node:fs';
import path from 'node:path';

/** The trees that leave this machine. */
export const SHIPPED_TREES = ['dist', 'release'];
/** Extensions worth reading for a reference; everything else is treated as binary payload. */
const TEXT_EXT = /\.(m?js|cjs|jsx|tsx?|json|html?|css|map|txt|md|ya?ml|toml|plist|sh|command|bat|ps1|nsh|ini|cfg|conf|xml|svg)$/i;
const MAX_SCAN_BYTES = 4 * 1024 * 1024;

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

/**
 * Returns the errors that make an external-tool entry shippable-to-a-user, or nothing. `cacheDirs` are the absolute cache
 * roots the tools are installed into; the entry's own URL basename is added so the archive itself counts too.
 */
export function externalToolShipmentErrors({ root, entries, cacheDirs = [] }) {
  const errors = [];
  const tools = (entries ?? []).filter((e) => e.use === 'external-tool');
  if (!tools.length) return errors;

  const markers = new Map(); // marker string -> entry name
  for (const dir of cacheDirs) if (dir) markers.set(path.resolve(dir), 'the toolchain cache directory');
  for (const t of tools) {
    try { markers.set(path.basename(new URL(t.url).pathname), t.name); } catch { /* a bad URL is the ledger's own error */ }
  }
  const hit = (text) => {
    for (const [m, who] of markers) if (m && text.includes(m)) return { marker: m, who };
    return null;
  };

  // 1. what the desktop build declares it will pack
  const pkgPath = path.join(root, 'desktop/package.json');
  if (fs.existsSync(pkgPath)) {
    let build = {};
    try { build = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).build ?? {}; } catch { build = {}; }
    for (const f of build.files ?? []) {
      const from = typeof f === 'string' ? f : String(f?.from ?? '');
      const found = hit(from);
      if (found) errors.push(`desktop/package.json build.files packs "${from}", which reaches ${found.who} (${found.marker}); a downloaded tool never ships to a user`);
    }
    for (const r of build.extraResources ?? []) {
      const from = typeof r === 'string' ? r : String(r?.from ?? '');
      const found = hit(from);
      if (found) errors.push(`desktop/package.json extraResources copies from "${from}", which reaches ${found.who} (${found.marker}); a downloaded tool never ships to a user`);
      for (const filter of (typeof r === 'object' ? r?.filter ?? [] : [])) {
        const f = hit(String(filter));
        if (f) errors.push(`desktop/package.json extraResources filter "${filter}" reaches ${f.who} (${f.marker}); a downloaded tool never ships to a user`);
      }
    }
  }

  // 2. what is already sitting in a tree that leaves this machine
  for (const tree of SHIPPED_TREES) {
    for (const file of walk(path.join(root, tree))) {
      if (!TEXT_EXT.test(file)) continue;
      let size = 0;
      try { size = fs.statSync(file).size; } catch { continue; }
      if (size > MAX_SCAN_BYTES) continue;
      let text = '';
      try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
      const found = hit(text);
      if (found) {
        const rel = path.relative(root, file).split(path.sep).join('/');
        errors.push(`${rel} references ${found.who} (${found.marker}); nothing in a shipped tree may reference a downloaded external tool`);
      }
    }
  }
  return errors;
}
