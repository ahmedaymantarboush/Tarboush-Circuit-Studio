// The condition that keeps "external-tool" from becoming a hole: a tool we download to a cache outside the repo is run
// on a build host, never handed to a user. Nothing under desktop build.files or extraResources, and nothing inside the
// dist or release trees, may reference the cache directory or an external tool's files. Run by scripts/check-ledgers.mjs.
//
// This scan fails closed. It is the only thing standing between a downloaded compiler and a shipped installer, so a
// desktop/package.json it cannot read, a missing build section, or a build config that has moved somewhere it does not
// read is an error, not a pass. What it cannot do is stated in SHIPMENT_SCAN_GAPS rather than left to be assumed.
import fs from 'node:fs';
import path from 'node:path';

/** The trees that leave this machine. */
export const SHIPPED_TREES = ['dist', 'release'];
/** Extensions worth reading for a reference; everything else is treated as binary payload. */
const TEXT_EXT = /\.(m?js|cjs|jsx|tsx?|json|html?|css|map|txt|md|ya?ml|toml|plist|sh|command|bat|ps1|nsh|ini|cfg|conf|xml|svg)$/i;
const MAX_SCAN_BYTES = 4 * 1024 * 1024;
/** Build configs that would mean the pack list lives somewhere this scan is not reading. */
export const BUILD_CONFIG_FILES = ['electron-builder.yml', 'electron-builder.yaml', 'electron-builder.json', 'electron-builder.json5', 'electron-builder.toml', 'electron-builder.js', 'electron-builder.cjs', 'electron-builder.mjs', 'electron-builder.config.js', 'electron-builder.config.cjs', 'electron-builder.config.mjs'];
/**
 * Stated, not hidden: this scan reads text files. It does not open binaries or asar archives, and it cannot see a path
 * assembled at runtime (os.homedir() plus segments, or an env var read at launch). A dist file that builds the cache
 * path that way is missed today; the markers catch the literal spellings, not the construction.
 */
export const SHIPMENT_SCAN_GAPS = 'text files only: binary files and asar archives are not opened, and a path assembled at runtime (os.homedir() plus segments, or an env var read at launch) is not seen';

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    // node_modules is not skipped: extraResources copies ../dist wholesale, so a vendored tree inside a shipped tree
    // ships too and has to be read like anything else.
    if (e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

/**
 * Returns the errors that make an external-tool entry shippable-to-a-user, or nothing. `cacheDirs` are the absolute cache
 * roots the tools are installed into; the entry's own URL basename is added so the archive itself counts too.
 */
export function externalToolShipmentErrors({ root, entries, cacheDirs = [], markers: extraMarkers = [] }) {
  const errors = [];
  const tools = (entries ?? []).filter((e) => e.use === 'external-tool');
  if (!tools.length) return errors;

  const markers = new Map(); // marker string -> entry name
  for (const dir of cacheDirs) if (dir) markers.set(path.resolve(dir), 'the toolchain cache directory');
  // The cache's own name and the env var that relocates it: a file can name the cache without the absolute path.
  for (const m of extraMarkers) if (m) markers.set(String(m), 'the toolchain cache directory or its environment variable');
  for (const t of tools) {
    try { markers.set(path.basename(new URL(t.url).pathname), t.name); } catch { /* a bad URL is the ledger's own error */ }
  }
  const hit = (text) => {
    for (const [m, who] of markers) if (m && text.includes(m)) return { marker: m, who };
    return null;
  };

  // 1. what the desktop build declares it will pack. Fails closed: a pack list this scan cannot read is not a pass.
  const pkgPath = path.join(root, 'desktop/package.json');
  for (const where of [root, path.join(root, 'desktop')]) {
    for (const name of BUILD_CONFIG_FILES) {
      if (fs.existsSync(path.join(where, name))) {
        const rel = path.relative(root, path.join(where, name)).split(path.sep).join('/');
        errors.push(`${rel} holds a build config this scan does not read (it reads desktop/package.json "build"); teach external-tool-shipping.mjs about it or the pack list goes unchecked`);
      }
    }
  }
  let build = null;
  if (!fs.existsSync(pkgPath)) {
    errors.push('desktop/package.json is missing, so this scan cannot see what the desktop build packs; refusing to pass with the pack list unread');
  } else {
    let pkg = null;
    try { pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')); } catch (e) {
      errors.push(`desktop/package.json cannot be parsed (${e instanceof Error ? e.message : String(e)}); the pack list is unreadable, so the shipping scan refuses to pass`);
    }
    if (pkg) {
      build = pkg.build;
      if (!build || typeof build !== 'object') {
        errors.push('desktop/package.json has no "build" section, so the pack list has moved somewhere this scan does not read; refusing to pass');
        build = null;
      }
    }
  }
  if (build) {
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
