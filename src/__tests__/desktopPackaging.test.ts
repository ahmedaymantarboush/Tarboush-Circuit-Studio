// Packaging and setup-script checks that run on Linux. They do NOT prove a Mac build works; they stop the known mistakes:
// a desktop module missing from the packaged file list, an engine that is not bundled, and path text inside script source.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(__dirname, '../..');
const desktop = path.join(root, 'desktop');
const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const sh = fs.readFileSync(path.join(root, 'scripts', 'mac-setup.sh'), 'utf8');

describe('desktop package file list', () => {
  // Build-time hooks run on the build host only (electron-builder afterPack). They must NOT be in build.files: shipping
  // them would put a build helper inside the app and make @electron/fuses a runtime dependency of the packaged build.
  // The rule is stated here, not a skip list: the runtime graph starts at main.cjs and preload.cjs, and the three hooks are named with the reason.
  // Nothing is outside the runtime graph on purpose any more: the dormant real-Wi-Fi slices (netPolicy, netGrants, netConsent) were deleted under Security's ruling of 2026-12-05, so UNWIRED is empty and the inventory test fails if a desktop module stops being reachable.
  // asarIntegrityPath.cjs is the rewrite afterPack applies to the Windows executable's asar-integrity resource: a build
  // host concern, so it belongs here and never in build.files.
  const BUILD_HOOKS = ['afterPack.cjs', 'adhocSign.cjs', 'fuses.cjs', 'asarIntegrityPath.cjs'];
  const ENTRY_POINTS = ['main.cjs', 'preload.cjs'];
  const requiresOf = (f: string) =>
    [...fs.readFileSync(path.join(desktop, f), 'utf8').matchAll(/\b(?:require|import)\s*\(\s*'(\.[^'\n]*\.cjs)'\s*\)/g)].map((m) => path.normalize(m[1]).replace(/^\.\//, ''));
  const required = new Set<string>(); // every module reachable from the runtime entry points, entries included
  const walk = (f: string) => { if (required.has(f)) return; required.add(f); if (fs.existsSync(path.join(desktop, f))) requiresOf(f).forEach(walk); };
  ENTRY_POINTS.forEach(walk);
  it('lists every module the runtime entry points reach, and each exists', () => {
    expect(required.size).toBeGreaterThan(10);
    for (const f of required) { expect(pkg.build.files, f).toContain(f); expect(fs.existsSync(path.join(desktop, f)), f).toBe(true); }
  });
  // Closed inventory: every desktop/*.cjs is in exactly one class. Not "every module must be reachable".
  // UNWIRED modules are outside the runtime graph on purpose; moving one into the graph means taking it off this list.
  // Empty since the three dormant real-Wi-Fi slices were deleted (Security's ruling of 2026-12-05). Kept as the place a
  // future dormant module must be declared, so the one-class rule keeps its teeth.
  const UNWIRED: Record<string, string> = {};
  it('places every desktop/*.cjs in exactly one class: runtime and packaged, build hook, or unwired', () => {
    const all = fs.readdirSync(desktop).filter((f) => f.endsWith('.cjs'));
    expect(all.length).toBeGreaterThan(10);
    for (const f of all) {
      const classes = [
        required.has(f) && pkg.build.files.includes(f) ? 'runtime' : null,
        BUILD_HOOKS.includes(f) ? 'hook' : null,
        f in UNWIRED ? 'unwired' : null,
      ].filter(Boolean);
      expect(classes, `${f} must be in exactly one class (runtime+listed, build hook, unwired); got ${JSON.stringify(classes)}`).toHaveLength(1);
      if (f in UNWIRED) { expect(required.has(f), `${f} is unwired but the runtime reaches it: take it off UNWIRED`).toBe(false); expect(UNWIRED[f]).toBeTruthy(); }
    }
  });
  it('uses only the single-quoted literal require form in desktop files', () => {
    for (const f of fs.readdirSync(desktop).filter((x) => x.endsWith('.cjs'))) {
      const src = fs.readFileSync(path.join(desktop, f), 'utf8');
      expect(src.match(/\brequire\s*\(\s*(?!'[^'\n]*'\s*\))/g), `${f} uses a require form other than require('literal')`).toBeNull();
    }
  });
  it('keeps the build hooks out of the package and out of the runtime require graph', () => {
    for (const f of BUILD_HOOKS) { expect(pkg.build.files, f).not.toContain(f); expect(required.has(f), `${f} is required at runtime`).toBe(false); }
  });
  it('lists the files main.cjs itself needs and the afterPack hook exists', () => {
    expect(pkg.build.files).toContain('main.cjs'); expect(pkg.build.files).toContain('preload.cjs');
    expect(fs.existsSync(path.join(desktop, pkg.build.afterPack))).toBe(true);
  });
  it('does NOT redistribute the engine or ROMs in the package, and main.cjs still reads them from resources only if present', () => {
    const res = JSON.stringify(pkg.build.extraResources);
    expect(res).not.toMatch(/esp32sim/i);
    expect(res).not.toMatch(/vendor/);
    expect(JSON.stringify(pkg.build.files)).not.toMatch(/vendor|esp32sim\/|\.elf|\.wasm/);
  });
  it('package:mac is an announced engine-free build and the dist target builds an unsigned, ad-hoc signed mac app', () => {
    expect(fs.readFileSync(path.join(root, 'scripts', 'package-mac.mjs'), 'utf8')).toMatch(/engine-free build/);
    expect(fs.readFileSync(path.join(root, 'scripts', 'package-mac.mjs'), 'utf8')).not.toMatch(/installStatus/);
    expect(pkg.build.mac.identity).toBeNull();
    expect(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['package:mac']).toBe('node scripts/package-mac.mjs');
  });
});

describe('mac-setup.sh', () => {
  it('is valid shell', () => { expect(spawnSync('bash', ['-n', path.join(root, 'scripts', 'mac-setup.sh')]).status).toBe(0); });
  it('never builds JavaScript source from shell variables or paths', () => {
    for (const l of sh.split('\n')) {
      const m = /node\s+(?:-p|-e)\s+(.*)$/.exec(l);
      if (!m) continue;
      expect(m[1].startsWith("'"), l).toBe(true); // single-quoted: the shell cannot put anything into the JS text
      expect(m[1].slice(1, m[1].indexOf("'", 1)), l).not.toMatch(/\$|`/);
    }
  });
  it('reads the pin through the fixed helper, guards mktemp, cleans up and bounds the download', () => {
    expect(sh).toMatch(/rustup-pin\.mjs/);
    expect(sh).toMatch(/mktemp -d\)" \|\| fail/);
    expect(sh).toMatch(/trap 'rm -rf "\$TMPD"' EXIT/);
    expect(sh).toMatch(/--proto '=https' --proto-redir '=https'/);
    expect(sh).toMatch(/--max-time \d+/); expect(sh).toMatch(/--max-filesize \d+/); expect(sh).toMatch(/--max-redirs \d/);
    expect(sh.indexOf('shasum -a 256')).toBeLessThan(sh.indexOf('"$RI" -y'));
    expect(sh).toMatch(/unverified|NOT been run on a Mac/i);
  });
  it('defaults to the web app and offers the desktop window by flag', () => {
    expect(sh).toMatch(/--desktop\) DESKTOP=1/);
    expect(sh).toMatch(/node scripts\/start\.mjs \|\| fail/);
  });
});

describe('rustup pin helper', () => {
  const run = (file: string, target: string) => spawnSync(process.execPath, [path.join(root, 'scripts', 'rustup-pin.mjs'), file, target], { encoding: 'utf8' });
  const pins = path.join(root, 'engines', 'esp32sim', 'rustup-pins.json');
  it('prints release, base and hash for both Mac targets and refuses anything else', () => {
    for (const t of ['aarch64-apple-darwin', 'x86_64-apple-darwin']) { const r = run(pins, t); expect(r.status).toBe(0); expect(r.stdout.trim().split(' ')).toHaveLength(3); }
    for (const t of ['x86_64-unknown-linux-gnu', "x'; echo hi; '", '', '../x']) expect(run(pins, t).status, t).not.toBe(0);
  });
  it('rejects a pin with a wrong base, release or hash, and works from a path with an apostrophe', () => {
    const base = JSON.parse(fs.readFileSync(pins, 'utf8'));
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), "it's "));
    const w = (o: unknown) => { const f = path.join(dir, 'p.json'); fs.writeFileSync(f, JSON.stringify(o)); return f; };
    expect(run(w(base), 'aarch64-apple-darwin').status).toBe(0);
    expect(run(w({ ...base, base: 'http://static.rust-lang.org/rustup/archive' }), 'aarch64-apple-darwin').status).not.toBe(0);
    expect(run(w({ ...base, release: '1.29' }), 'aarch64-apple-darwin').status).not.toBe(0);
    expect(run(w({ ...base, targets: { 'aarch64-apple-darwin': { sha256: 'abc' } } }), 'aarch64-apple-darwin').status).not.toBe(0);
    expect(run(w({ ...base, targets: {} }), 'aarch64-apple-darwin').status).not.toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

// The mac zip target is reached by its npm script name, but the fuse check and the cleanup below it work in platforms. The
// two disagreed once: 'mac:zip' matched nothing in checkPackedFuses, which threw, and removeTargetOutput looked up an
// undefined helper and died with "own is not a function", so the run always ended non-zero and the post-pack fuse check
// never ran for that target. These read the hook, which is where the fix lives.
describe('dist target flags', () => {
  const dist = fs.readFileSync(path.join(root, 'scripts', 'dist.mjs'), 'utf8');
  it('gives the fuse check and the cleanup the platform, not the npm script name', () => {
    expect(dist).toContain("const platform = flag.split(':')[0];");
    expect(dist).toContain('checkPackedFuses(platform);');
    expect(dist).toContain('removeTargetOutput(platform);');
    // the map those two use is keyed by platform, so a name with a colon in it can never reach it
    expect(dist).toContain("mac: (n) =>");
    expect(dist).toContain("win: (n) =>");
    expect(dist).toContain("linux: (n) =>");
    // and the target itself still exists, under the name the release scripts call
    expect(dist).toContain("'mac-zip': () => distDesktop('mac:zip')");
  });
});
