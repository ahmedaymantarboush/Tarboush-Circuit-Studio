// The licence texts that travel inside the packaged app. A NOTICE that names a licence is not the licence, and the bytes have to
// name the right copyright holder: the bundled Apache text used to be SheetJS's copy, which credits the wrong project.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..', '..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

describe('licence texts carried by the packaged app', () => {
  it('ships the Apache-2.0 text for the mask ROMs, and it is not another project\'s copy', () => {
    const apache = read('engines/esp32sim/LICENSE-APACHE-2.0.txt');
    expect(apache).toContain('Apache License');
    expect(apache).toContain('Version 2.0, January 2004');
    expect(apache).toContain('limitations under the License.');
    // The copy that shipped until now carried this line; the canonical text has the bracketed placeholder instead.
    expect(apache).not.toContain('SheetJS');
    expect(apache).toContain('[yyyy] [name of copyright owner]');
  });

  it('ships the engine\'s MIT text with the upstream copyright line', () => {
    const mit = read('engines/esp32sim/LICENSE-MIT-esp32sim.txt');
    expect(mit).toContain('MIT License');
    expect(mit).toContain('Permission is hereby granted, free of charge');
    expect(mit).toContain('Joakim Eriksson');
    expect(mit).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('publishes both texts next to the engine and ROMs the page loads', () => {
    const assets = read('scripts/esp32simAssets.mjs');
    // The publish step copies both, by name, so neither can be dropped without this failing.
    expect(assets).toContain("fs.copyFileSync(apache, path.join(tmp, 'LICENSE-APACHE-2.0.txt'))");
    expect(assets).toContain("fs.copyFileSync(mit, path.join(tmp, 'LICENSE-MIT-esp32sim.txt'))");
    // and the NOTICE points at each text rather than only naming the licence
    expect(assets).toContain('Full licence text: LICENSE-MIT-esp32sim.txt in this directory.');
    expect(assets).toContain('Full licence text: LICENSE-APACHE-2.0.txt in this directory');
  });


  it('names the commit in BUILD.txt at the root of the packaged output', () => {
    const hook = read('desktop/afterPack.cjs');
    // written into appOutDir, which is the zip root for both platforms, and it carries the commit rather than only the file name
    expect(hook).toContain("path.join(context.appOutDir, 'BUILD.txt')");
    // a macOS zip packs only the .app, so the copy inside Contents/Resources is the one that reaches the archive
    expect(hook).toContain("'Contents', 'Resources');\n    fs.writeFileSync(path.join(resources, 'BUILD.txt'), text);");
    expect(hook).toContain("git(['rev-parse', 'HEAD'])");
    // a dirty tree must say so: a sha on a dirty build names a commit the bytes do not match
    expect(hook).toContain('working tree was DIRTY at build time');
    // the built line is the commit's committer date, not the wall clock, so the file is a function of the sha
    expect(hook).toContain("git(['show', '-s', '--format=%cI', sha || 'HEAD'])");
    expect(hook).not.toContain('new Date().toISOString()');
    // and the bundle's own build note comes from the same place, or every build renames the bundle
    const vite = read('vite.config.ts');
    expect(vite).toContain("execFileSync('git', ['show', '-s', '--format=%cI', 'HEAD']");
    expect(vite).not.toContain('new Date().toISOString()');
  });

  it('carries the project\'s own licence, not only the third parties\' notices', () => {
    // The 15 December build carried Electron's, Chromium's and the engine's texts and nothing covering our own code.
    const own = read('LICENSE.md');
    expect(own).toContain('Apache License');
    expect(own).toContain('Version 2.0, January 2004');
    const hook = read('desktop/afterPack.cjs');
    // the source is the repo's own file, and a missing one fails the build rather than shipping a package without it
    expect(hook).toContain("path.join(__dirname, '..', 'LICENSE.md')");
    expect(hook).toContain("The project's own LICENSE.md is missing from");
    // it lands in both outputs, at the same places the notices go: the Mac bundle's Resources and the Windows payload root
    expect(hook).toContain("fs.copyFileSync(licence, path.join(resources, 'LICENSE.md'))");
    expect(hook).toContain("fs.copyFileSync(licence, path.join(context.appOutDir, 'LICENSE.md'))");
    // and the build note says the package carries it, or BUILD.txt under-reports what shipped
    expect(hook).toContain("LICENSE.md (the project\\'s own Apache-2.0 text)");
    // the copy is wired into the pack, not only defined
    expect(hook).toContain('copyProjectLicence(context);');
  });

  it('carries Electron\'s own notices, which electron-builder leaves out of a macOS .app', () => {
    const chromium = read('desktop/build/electron-notices/LICENSES.chromium.html');
    const electron = read('desktop/build/electron-notices/LICENSE.electron.txt');
    expect(chromium.length).toBeGreaterThan(1_000_000);
    expect(chromium).toContain('Chromium');
    expect(electron).toContain('Electron');
    const hook = read('desktop/afterPack.cjs');
    expect(hook).toContain("'LICENSES.chromium.html'");
    expect(hook).toContain("'LICENSE.electron.txt'");
    // the copy has to happen for darwin, into Contents/Resources, or the Mac bundle ships without them
    expect(hook).toContain("context.electronPlatformName === 'darwin'");
    expect(hook).toContain("'Contents', 'Resources'");
  });
});
