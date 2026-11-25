import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const downloadsDir = path.join(distDir, 'downloads');
const releaseDir = path.join(rootDir, 'release');

fs.mkdirSync(downloadsDir, { recursive: true });

// 1. Build single-file completely self-contained HTML application
const distIndexPath = path.join(distDir, 'index.html');
if (!fs.existsSync(distIndexPath)) {
  throw new Error('dist/index.html missing — run vite build first');
}

let html = fs.readFileSync(distIndexPath, 'utf-8');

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
html = html.replace(/<link[^>]*rel=["']manifest["'][^>]*>\s*/gi, '');

const standaloneOut = path.join(distDir, 'TarboushCircuitStudio-Standalone.html');
fs.writeFileSync(standaloneOut, html, 'utf-8');
const standaloneSizeBytes = fs.statSync(standaloneOut).size;
console.log(
  `[build-apps] Generated self-contained standalone app: dist/TarboushCircuitStudio-Standalone.html (${(standaloneSizeBytes / 1024).toFixed(1)} KB)`
);

// 2. Build native macOS Desktop .app bundle (on macOS) with embedded offline app.html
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

// 3. Emit artifact manifest JSON for AppsDownloadPage & verification
const buildManifest = {
  appName: 'Tarboush Circuit Studio',
  version: '1.0.0',
  generatedAt: new Date().toISOString(),
  selfContained: true,
  standaloneHtmlPath: './TarboushCircuitStudio-Standalone.html',
  standaloneSizeBytes,
  macosZipPath: macosAppBuilt ? './downloads/TarboushCircuitStudio-macOS-App.zip' : null,
  macosZipSizeBytes,
  electronWrapperDir: 'desktop/',
  capacitorMobileDir: 'mobile/',
  pwaManifestPath: './manifest.webmanifest',
};
fs.writeFileSync(path.join(downloadsDir, 'build-manifest.json'), JSON.stringify(buildManifest, null, 2), 'utf-8');
