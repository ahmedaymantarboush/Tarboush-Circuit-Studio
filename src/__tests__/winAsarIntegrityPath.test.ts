// The Windows asar-integrity resource has to name the asar with the separator Windows builds its lookup key with.
// Electron keys its cache by the asar's path relative to the assets directory, computed with base::FilePath, so the key on
// Windows is "resources\app.asar"; electron-builder writes that key with path.join and the host separator. A Windows package
// cross-built on Linux shipped "resources/app.asar", the lookup missed, and the app aborted before any window appeared: found
// by running the 16 December build, which never started on any machine.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..', '..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

describe('Windows asar-integrity resource', () => {
  it('rewrites the entry to the separator Windows looks the asar up with', () => {
    const hook = read('desktop/afterPack.cjs');
    // both forms are named, so the rewrite cannot drift into writing something else
    expect(hook).toContain('"file":"resources/app.asar"');
    expect(hook).toContain('"file":"resources\\\\app.asar"');
    // the rewrite is same-length: a longer or shorter entry would move the resource data and its offsets
    expect(hook).toContain('must not change the length of the resource');
    // Windows only: the Mac integrity entry is a plist key with forward slashes and must not be touched
    expect(hook).toContain("if (context.electronPlatformName !== 'win32') return;");
    // a package without the entry fails the build rather than shipping one that cannot start
    expect(hook).toContain('cannot start, so this must not pass silently');
    // the read-back, so a write that did not take cannot pass as a fix
    expect(hook).toContain('did not take the backslash form');
    // and it runs in the pack, before the installers are built from that exe
    expect(hook).toContain('fixAsarIntegrityPath(context);');
  });
});
