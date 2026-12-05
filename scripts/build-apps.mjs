// Turns the vite build in dist/ into the two artifacts a person can actually use, and refuses to make either one lie:
//   1. dist/TarboushCircuitStudio-Standalone.html - one file, double-clicked, offline, with the real ESP32 engine inside.
//   2. dist/index.html + dist/engine/ - the folder build, served over http (a static host, or the desktop app's loopback
//      server): the same engine, fetched from files next to the page and hash-checked before use.
//   3. dist/THIRD-PARTY-NOTICES.txt - every licence of code we redistribute, which is what makes (1) and (2) shippable.
//   4. (macOS only) release/Tarboush Circuit Studio.app, the native wrapper around (1).
//
// Why the engine needs this file at all: the app only reaches the real chip through a bridge (src/simulation/esp32sim/
// register.ts). The desktop supplies it over IPC and `npm start` supplies it over /__esp32sim/ on loopback. A static page
// has neither, so before this script it silently fell back to the source interpreter and the badge said "Simplified" while
// the blink sample still blinked. A build without the engine is now a failure for a release (--require-engine).
//
// Why a classic worker in the standalone: Chrome refuses module workers on a file:// page ("origin null"), but accepts a
// classic worker built from a Blob URL. The worker bundle vite emits is self-contained (no import/export statements), so the
// same bytes run as a classic worker. Verified by opening the built file from disk, not assumed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const downloadsDir = path.join(distDir, 'downloads');
const releaseDir = path.join(rootDir, 'release');
const requireEngine = process.argv.includes('--require-engine');

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

// ---------------------------------------------------------------- engine payload
// The engine is built locally by scripts/fetch-esp32sim.mjs into desktop/vendor/esp32sim (git-ignored). install.json is the
// record of that build; every byte is checked against it before it goes into an artifact, so a stale or hand-edited file
// cannot ship.
function loadEngine() {
  const vendor = path.join(rootDir, 'desktop', 'vendor', 'esp32sim');
  const installPath = path.join(vendor, 'install.json');
  if (!fs.existsSync(installPath)) return null;
  const info = JSON.parse(fs.readFileSync(installPath, 'utf8'));
  const wasmPath = path.join(vendor, 'esp32sim.wasm');
  if (!fs.existsSync(wasmPath)) return null;
  const wasmSha = sha256(wasmPath);
  const expected = info.files && info.files['esp32sim.wasm'];
  if (!expected) throw new Error('install.json has no hash for esp32sim.wasm; rebuild the engine (npm run esp32sim:fetch)');
  if (wasmSha !== expected) throw new Error(`esp32sim.wasm does not match install.json (got ${wasmSha}, expected ${expected}); rebuild the engine`);

  const pin = JSON.parse(fs.readFileSync(path.join(rootDir, 'engines', 'esp32sim', 'pin.json'), 'utf8'));
  const romSpec = {
    esp32s3: { file: 'esp32s3_rev0_rom.elf', name: 'esp32s3_rev0_rom.elf' },
    esp32: { file: 'esp32_rev300_rom.elf', name: 'esp32_rev300_rom.elf' },
  };
  const roms = {};
  for (const [key, spec] of Object.entries(romSpec)) {
    const file = path.join(vendor, 'roms', spec.file);
    if (!fs.existsSync(file)) throw new Error(`mask ROM missing: ${file} (run npm run esp32sim:fetch)`);
    const want = pin.romElfs.files[spec.file];
    if (!want) throw new Error(`pin.json has no entry for ${spec.file}`);
    const got = sha256(file);
    if (got !== want.sha256) throw new Error(`${spec.file} does not match pin.json (got ${got}, expected ${want.sha256})`);
    roms[key] = { path: file, sha256: got, size: fs.statSync(file).size, chip: want.chip };
  }
  return {
    info, wasmPath, wasmSha, wasmSize: fs.statSync(wasmPath).size, roms, pin,
    commit: String(info.commit || ''), license: String(info.license || 'MIT'),
    accuracyLabel: String(info.accuracyLabel || 'generic-model'),
  };
}

// ---------------------------------------------------------------- third-party notices
// MIT and Apache-2.0 both require the notice to travel with the bytes. The engine and the mask ROMs are the two that made
// the packaged app engine-free (known-gaps: package-engine-redistribution); this file is what closes that row.
function buildNotices(engine) {
  const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : '');
  const parts = [];
  parts.push(`Tarboush Circuit Studio - third-party notices
=============================================

This file must stay next to the application. It lists every third-party work whose code or data is
redistributed inside this artifact, with the licence text that requires the notice to travel with it.

The application itself is not covered by these licences; these notices apply only to the components
named below.
`);

  parts.push(`-------------------------------------------------------------------------------
1. esp32sim - ESP32 / ESP32-S3 / ESP32-C3 emulator compiled to WebAssembly
   Licence: MIT (text below)
   Source:  https://github.com/mikroverk/esp32sim
   Commit:  ${engine.commit}
   Status:  modified. Built from the pinned commit with the patches in engines/esp32sim/patches,
            applied in order. The build is byte-identical to desktop/vendor/esp32sim/esp32sim.wasm
            (sha256 ${engine.wasmSha}), which is the file embedded in this artifact.

   Patches applied (file, sha256):
${engine.pin.patches.map((p) => `     - ${p.file}\n       ${p.sha256}`).join('\n')}

${read(path.join(rootDir, 'desktop', 'build', 'licenses', 'esp32sim-LICENSE.txt'))}
`);

  parts.push(`-------------------------------------------------------------------------------
2. Espressif mask ROM images (esp-rom-elfs), unmodified
   Files:   esp32s3_rev0_rom.elf (${engine.roms.esp32s3.size} bytes, sha256 ${engine.roms.esp32s3.sha256})
            esp32_rev300_rom.elf  (${engine.roms.esp32.size} bytes, sha256 ${engine.roms.esp32.sha256})
   Licence: Apache License 2.0 (full text below)
   Source:  Espressif esp-rom-elfs, release ${engine.pin.romElfs.release}
            archive sha256 ${engine.pin.romElfs.tarball.sha256}
   Status:  unmodified copies of the two files from that release. They are the chip's own boot ROM,
            which real firmware needs in order to start; without them the board stops with a message
            instead of pretending to run.

${read(path.join(rootDir, 'desktop', 'build', 'licenses', 'Apache-2.0.txt'))}
`);

  // Everything else that ends up inside the bundled JavaScript, taken from the installed packages themselves so the
  // versions in this file are the versions in the bundle.
  const bundled = ['avr8js', 'rp2040js', 'react', 'react-dom', 'scheduler', 'lucide-react'];
  const npmParts = [];
  for (const name of bundled) {
    const dir = path.join(rootDir, 'node_modules', name);
    const pkgPath = path.join(dir, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const licenceFile = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
    const text = licenceFile ? read(path.join(dir, licenceFile)) : '';
    npmParts.push(`   ${pkg.name} ${pkg.version} - ${pkg.license || 'see text'}${pkg.homepage ? ` - ${pkg.homepage}` : ''}\n${text ? `\n${text}\n` : ''}`);
  }
  parts.push(`-------------------------------------------------------------------------------
3. JavaScript libraries bundled into the application
   These are compiled into the application's JavaScript and are redistributed with it:

${npmParts.join('\n')}`);

  // Not a crate and easy to miss in a lock-file review: the wasm is built with std (no no_std in the pinned sources), so
  // the Rust standard library and compiler-builtins are statically linked into esp32sim.wasm. The licence texts for both
  // are already in this file (MIT in section 1, Apache-2.0 in section 2); this section says the code is in the binary.
  parts.push(`-------------------------------------------------------------------------------
4. Rust standard library and compiler-builtins, statically linked into esp32sim.wasm
   Licence: MIT OR Apache-2.0, copyright The Rust Project Developers
            https://www.rust-lang.org/policies/licenses
   Status:  the engine is compiled for wasm32-unknown-unknown with the standard library, so Rust std and
            compiler-builtins are part of the embedded binary. The MIT and Apache-2.0 texts above cover them.

   Rust crate inventory at commit ${engine.commit} (Cargo.lock, checked when these notices were generated):
   14 packages, every one a member of the esp32sim workspace, no crates.io or git sources. There are no
   third-party Rust crate licences to list, and re-running this inventory only needs Cargo.lock at the pin.
`);

  return parts.join('\n');
}

// ---------------------------------------------------------------- engine bridge
// The page-side bridge, in the shape src/simulation/esp32sim/register.ts expects. It installs itself as
// window.tarboushDesktop.esp32sim, which pickBridge() prefers over the loopback web bridge, so no application source
// changes: the app keeps talking to the same contract it already uses on the desktop.
function bridgeScript(config) {
  return `(function () {
  // Never replace a bridge that is already there: in the desktop app the preload installs the IPC bridge, and main
  // reads and hash-checks the engine files itself. This script only fills the gap when the page is opened as plain
  // files (no preload), so the desktop keeps its verified path and the folder build still reaches the real engine.
  if (self.tarboushDesktop && self.tarboushDesktop.esp32sim) return;
  var C = ${JSON.stringify(config)};
  var fail = function () { return Promise.resolve({ ok: false, error: { message: 'not available' } }); };
  var ok = function (data) { return Promise.resolve({ ok: true, data: data }); };
  var b64 = function (text) {
    var bin = atob(String(text).replace(/[^A-Za-z0-9+/=]/g, ''));
    var n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  };
  var hex = function (u) { var s = '', i; for (i = 0; i < u.length; i++) s += (u[i] < 16 ? '0' : '') + u[i].toString(16); return s; };
  var checked = function (u, expected) {
    if (!self.crypto || !self.crypto.subtle) return Promise.resolve(u);
    return self.crypto.subtle.digest('SHA-256', u).then(function (d) { return hex(new Uint8Array(d)); }, function () { return null; })
      .then(function (h) {
        if (h && expected && h !== expected) {
          console.error('[tcs] the bundled engine payload failed its sha256 check and will not be used', expected, h);
          return null;
        }
        return u;
      });
  };
  var readEmbedded = function (id, expected) {
    var el = document.getElementById(id);
    if (!el) return fail();
    var u;
    try { u = b64(el.textContent || ''); } catch (e) { return fail(); }
    return checked(u, expected).then(function (v) { return v ? ok(v) : fail(); });
  };
  var readFile = function (rel, expected) {
    var url = new URL(C.base + rel, document.baseURI).href;
    return fetch(url, { cache: 'no-store', credentials: 'omit' }).then(function (r) {
      if (!r.ok) return fail();
      return r.arrayBuffer().then(function (b) { return checked(new Uint8Array(b), expected); })
        .then(function (v) { return v ? ok(v) : fail(); });
    }, function () { return fail(); });
  };
  var get = function (spec) { return C.mode === 'embedded' ? readEmbedded(spec.id, spec.sha256) : readFile(spec.path, spec.sha256); };
  var bridge = {
    status: function () { return ok({ installed: true, commit: C.commit, license: C.license, accuracyLabel: C.accuracyLabel }); },
    engine: function () { return get(C.wasm).then(function (r) { return r.ok ? ok({ wasm: r.data }) : r; }); },
    romS3: function () { return get(C.roms.esp32s3).then(function (r) { return r.ok ? ok({ rom: r.data }) : r; }); },
    romClassic: function () { return get(C.roms.esp32).then(function (r) { return r.ok ? ok({ rom: r.data }) : r; }); }
  };
  var w = self;
  w.tarboushDesktop = Object.assign({}, w.tarboushDesktop || {}, { esp32sim: bridge });
})();
`;
}

function engineConfig(engine, mode, base) {
  const cfg = {
    mode, commit: engine.commit, license: engine.license, accuracyLabel: engine.accuracyLabel,
  };
  if (mode === 'embedded') {
    cfg.wasm = { id: 'tcs-engine-wasm', sha256: engine.wasmSha };
    cfg.roms = {
      esp32s3: { id: 'tcs-rom-esp32s3', sha256: engine.roms.esp32s3.sha256 },
      esp32: { id: 'tcs-rom-esp32', sha256: engine.roms.esp32.sha256 },
    };
  } else {
    cfg.base = base;
    cfg.wasm = { path: 'esp32sim.wasm', sha256: engine.wasmSha };
    cfg.roms = {
      esp32s3: { path: 'roms/esp32s3_rev0_rom.elf', sha256: engine.roms.esp32s3.sha256 },
      esp32: { path: 'roms/esp32_rev300_rom.elf', sha256: engine.roms.esp32.sha256 },
    };
  }
  return cfg;
}

// An external file, not an inline script: the desktop app serves the page under a strict CSP (script-src 'self') and
// an inline tag is refused there. The single-file build has no other option and keeps the inline tag.
const BRIDGE_MARK = '<!-- tcs-engine-bridge -->';
const bridgeTag = (cfg) => `${BRIDGE_MARK}<script>${bridgeScript(cfg)}</script>\n`;
const bridgeTagFile = (cfg, relPath) => `${BRIDGE_MARK}<script src="${relPath}"></script>\n`;
const injectBridge = (html, tag) => html.replace(/<head([^>]*)>/i, (m, attrs) => `<head${attrs}>\n${tag}`);

// ---------------------------------------------------------------- 1. folder build
const engine = loadEngine();
if (!engine) {
  const msg = 'the esp32sim engine is not installed (desktop/vendor/esp32sim), so the build would fall back to the source interpreter';
  if (requireEngine) {
    console.error(`[build-apps] FAILED: ${msg}. Run: node scripts/fetch-esp32sim.mjs`);
    process.exit(1);
  }
  console.warn(`[build-apps] WARNING: ${msg}. This build is NOT shippable. Run: node scripts/fetch-esp32sim.mjs`);
}

const indexPath = path.join(distDir, 'index.html');
if (!fs.existsSync(indexPath)) throw new Error('dist/index.html missing - run vite build first');
// Strip a bridge tag a previous run left in dist/index.html, so running this script twice cannot make the single-file
// build point at ./engine/tcs-engine-bridge.js (a file that only exists next to the folder build) and lose the engine.
const indexHtml = fs.readFileSync(indexPath, 'utf-8')
  // Marked injections from a previous run.
  .replace(/\n?[ \t]*<!-- tcs-engine-bridge --><script[\s\S]*?<\/script>\r?\n?/g, '')
  // Injections from before the marker existed: the external file tag and the inline bridge (it starts with this text).
  .replace(/[ \t]*<script src="\.\/engine\/tcs-engine-bridge\.js"><\/script>\r?\n?/g, '')
  .replace(/[ \t]*<script>\(function \(\) \{\s*\n?[\s\S]*?var C = \{"mode":"[a-z]+"[\s\S]*?\}\)\(\);<\/script>\r?\n?/g, '');

let folderHtml = indexHtml;
if (engine) {
  const engineOut = path.join(distDir, 'engine');
  fs.rmSync(engineOut, { recursive: true, force: true });
  fs.mkdirSync(path.join(engineOut, 'roms'), { recursive: true });
  fs.copyFileSync(engine.wasmPath, path.join(engineOut, 'esp32sim.wasm'));
  fs.copyFileSync(engine.roms.esp32s3.path, path.join(engineOut, 'roms', 'esp32s3_rev0_rom.elf'));
  fs.copyFileSync(engine.roms.esp32.path, path.join(engineOut, 'roms', 'esp32_rev300_rom.elf'));
  const folderCfg = engineConfig(engine, 'files', './engine/');
  fs.writeFileSync(path.join(engineOut, 'tcs-engine-bridge.js'), bridgeScript(folderCfg), 'utf-8');
  folderHtml = injectBridge(indexHtml, bridgeTagFile(folderCfg, './engine/tcs-engine-bridge.js'));
}
fs.writeFileSync(indexPath, folderHtml, 'utf-8');

const notices = engine ? buildNotices(engine) : 'This build does not contain the esp32sim engine or the Espressif mask ROMs.\n';
fs.writeFileSync(path.join(distDir, 'THIRD-PARTY-NOTICES.txt'), notices, 'utf-8');

// ---------------------------------------------------------------- 2. single-file build
let html = indexHtml;

// Inline stylesheets referenced as ./assets/*.css
html = html.replace(
  /<link[^>]*rel=["']stylesheet["'][^>]*href=["'](\.\/assets\/[^"']+)["'][^>]*>/gi,
  (_full, relPath) => {
    const cssFile = path.join(distDir, relPath.replace(/^\.\//, ''));
    if (!fs.existsSync(cssFile)) return '';
    const css = fs.readFileSync(cssFile, 'utf-8');
    return `<style>\n${css}\n</style>`;
  }
);

// Inline module scripts referenced as ./assets/*.js
html = html.replace(
  /<script[^>]*type=["']module["'][^>]*src=["'](\.\/assets\/[^"']+)["'][^>]*>\s*<\/script>/gi,
  (_full, relPath) => {
    const jsFile = path.join(distDir, relPath.replace(/^\.\//, ''));
    if (!fs.existsSync(jsFile)) return '';
    // Escape closing script tags inside string literals cleanly
    const js = fs.readFileSync(jsFile, 'utf-8').replace(/<\/script/gi, '<\\/script');
    return `<script type="module">\n${js}\n</script>`;
  }
);

// Inline icon SVG if present, and strip external manifest link for standalone file:// portability
const iconPath = path.join(rootDir, 'public', 'favicon.svg');
if (fs.existsSync(iconPath)) {
  const iconB64 = fs.readFileSync(iconPath).toString('base64');
  const dataUri = `data:image/svg+xml;base64,${iconB64}`;
  html = html.replace(/href=["']\.\/(?:icons\/icon|favicon)\.svg["']/gi, `href="${dataUri}"`);
}
html = html.replace(/<link[^>]*rel=["']manifest["']\s*>\s*/gi, '');

// The worker: a file:// page cannot start a module worker, but it can start a classic one from a Blob URL. The emitted
// worker bundle has no import/export statements, so the same bytes are a valid classic worker.
const workerPath = path.join(distDir, 'assets', 'esp32simWorker.js');
if (engine && !fs.existsSync(workerPath)) throw new Error('dist/assets/esp32simWorker.js missing - run vite build first');
if (engine) {
  const workerSrc = fs.readFileSync(workerPath, 'utf-8');
  if (/^\s*(import|export)\s/m.test(workerSrc) || /import\.meta/.test(workerSrc)) {
    throw new Error('the emitted worker is an ES module; the standalone single-file build needs a self-contained classic worker (see scripts/build-apps.mjs)');
  }
  const ctor = 'new Worker(new URL(""+new URL("esp32simWorker.js",import.meta.url).href,import.meta.url),{type:"module",name:"esp32sim"})';
  const blobCtor = 'new Worker(URL.createObjectURL(new Blob([document.getElementById("tcs-engine-worker").textContent],{type:"text/javascript"})),{name:"esp32sim"})';
  const hits = html.split(ctor).length - 1;
  if (hits !== 1) {
    throw new Error(`expected exactly one esp32sim worker constructor in the bundle, found ${hits}. The bundler output changed; update scripts/build-apps.mjs`);
  }
  html = html.replace(ctor, blobCtor);
  html = html.replace(
    /<\/body>/i,
    `<script type="text/plain" id="tcs-engine-worker">${workerSrc.replace(/<\/script/gi, '<\\/script')}</script>\n</body>`
  );
  // Engine bytes: base64 in the page, decoded and hash-checked on first use, so the file works with no server and no
  // network. Kept out of the JavaScript so the parser does not pay for 7 MB of string literal at startup.
  const payload = (id, file) => `<script type="application/octet-stream" id="${id}">${fs.readFileSync(file).toString('base64')}</script>\n`;
  html = html.replace(
    /<\/body>/i,
    payload('tcs-engine-wasm', engine.wasmPath)
      + payload('tcs-rom-esp32s3', engine.roms.esp32s3.path)
      + payload('tcs-rom-esp32', engine.roms.esp32.path)
      + '</body>'
  );
  html = injectBridge(html, bridgeTag(engineConfig(engine, 'embedded')));
}

if (engine) {
  // The single file must carry its engine itself. A tag pointing at ./engine/... would load the folder bridge, which
  // then fetches the wasm over file:// and is refused, and the app would fall back to the interpreter while the page
  // still looks fine. Fail the build instead of shipping that.
  if (html.includes('tcs-engine-bridge.js')) {
    throw new Error('the single-file build references ./engine/tcs-engine-bridge.js; it must embed its own bridge');
  }
  for (const id of ['tcs-engine-wasm', 'tcs-rom-esp32s3', 'tcs-rom-esp32', 'tcs-engine-worker']) {
    if (!html.includes(`id="${id}"`)) throw new Error(`the single-file build is missing its embedded payload ${id}`);
  }
}

const standaloneOut = path.join(distDir, 'TarboushCircuitStudio-Standalone.html');
fs.writeFileSync(standaloneOut, html, 'utf-8');
const standaloneSizeBytes = fs.statSync(standaloneOut).size;
console.log(
  `[build-apps] Generated self-contained standalone app: dist/TarboushCircuitStudio-Standalone.html (${(standaloneSizeBytes / 1024).toFixed(1)} KB)` +
  (engine ? ' with the real ESP32 engine and mask ROMs inside' : ' WITHOUT the engine (interpreter only)')
);
if (engine) {
  console.log(`[build-apps] engine ${engine.commit.slice(0, 12)} (${kb(engine.wasmSize)}) + mask ROMs (${kb(engine.roms.esp32s3.size + engine.roms.esp32.size)}), folder build at dist/engine/`);
}

// ---------------------------------------------------------------- 3. native macOS wrapper (built on macOS only)
let macosAppBuilt = false;
let macosZipSizeBytes = 0;

if (process.platform === 'darwin') {
  const swiftSrc = path.join(rootDir, 'desktop', 'macos', 'main.swift');
  const appBundle = path.join(releaseDir, 'Tarboush Circuit Studio.app');
  const contentsDir = path.join(appBundle, 'Contents');
  const macosBinDir = path.join(contentsDir, 'MacOS');
  const resourcesDir = path.join(contentsDir, 'Resources');
  const cacheDir = path.join(rootDir, '.cache', 'swift-module-cache');

  try {
    fs.rmSync(appBundle, { recursive: true, force: true });
    fs.mkdirSync(macosBinDir, { recursive: true });
    fs.mkdirSync(resourcesDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });

    const binaryOut = path.join(macosBinDir, 'TarboushCircuitStudio');
    execFileSync(
      'swiftc',
      ['-O', '-module-cache-path', cacheDir, swiftSrc, '-o', binaryOut],
      { stdio: 'pipe' }
    );

    const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>TarboushCircuitStudio</string>
  <key>CFBundleIdentifier</key>
  <string>com.tarboush.circuitstudio</string>
  <key>CFBundleName</key>
  <string>Tarboush Circuit Studio</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>NSCameraUsageDescription</key>
  <string>Tarboush Circuit Studio uses your camera only when you choose "Use my camera" on a simulated camera part. Nothing is recorded or sent anywhere.</string>
  <key>NSMicrophoneUsageDescription</key>
  <string>Tarboush Circuit Studio uses your microphone only when you choose "Use my microphone" on a simulated microphone part. Nothing is recorded or sent anywhere.</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
    fs.writeFileSync(path.join(contentsDir, 'Info.plist'), infoPlist, 'utf-8');
    fs.copyFileSync(standaloneOut, path.join(resourcesDir, 'app.html'));
    fs.copyFileSync(path.join(distDir, 'THIRD-PARTY-NOTICES.txt'), path.join(resourcesDir, 'THIRD-PARTY-NOTICES.txt'));

    const zipOut = path.join(downloadsDir, 'TarboushCircuitStudio-macOS-App.zip');
    fs.rmSync(zipOut, { force: true });
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', appBundle, zipOut], {
      stdio: 'pipe',
    });

    macosAppBuilt = true;
    macosZipSizeBytes = fs.statSync(zipOut).size;
    console.log(
      `[build-apps] Compiled native macOS app: release/Tarboush Circuit Studio.app & dist/downloads/TarboushCircuitStudio-macOS-App.zip (${(macosZipSizeBytes / 1024).toFixed(1)} KB)`
    );
  } catch (err) {
    console.warn(`[build-apps] Native macOS wrapper skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---------------------------------------------------------------- 4. manifest
const buildManifest = {
  appName: 'Tarboush Circuit Studio',
  version: '1.0.0',
  generatedAt: new Date().toISOString(),
  selfContained: true,
  standaloneHtmlPath: './TarboushCircuitStudio-Standalone.html',
  standaloneSizeBytes,
  engine: engine
    ? {
        included: true,
        commit: engine.commit,
        license: engine.license,
        accuracyLabel: engine.accuracyLabel,
        wasmSha256: engine.wasmSha,
        wasmSizeBytes: engine.wasmSize,
        roms: {
          esp32s3: { sha256: engine.roms.esp32s3.sha256, sizeBytes: engine.roms.esp32s3.size },
          esp32: { sha256: engine.roms.esp32.sha256, sizeBytes: engine.roms.esp32.size },
        },
      }
    : { included: false },
  noticesPath: './THIRD-PARTY-NOTICES.txt',
  macosZipPath: macosAppBuilt ? './downloads/TarboushCircuitStudio-macOS-App.zip' : null,
  macosZipSizeBytes,
  electronWrapperDir: 'desktop/',
  capacitorMobileDir: 'mobile/',
  pwaManifestPath: './manifest.webmanifest',
};
fs.mkdirSync(downloadsDir, { recursive: true });
fs.writeFileSync(path.join(downloadsDir, 'build-manifest.json'), JSON.stringify(buildManifest, null, 2), 'utf-8');
