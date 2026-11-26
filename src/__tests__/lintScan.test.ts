import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { emptyRoot, realRoot, removeRoot, runScript } from './helpers/repoFixture';

let root: string; let probe: string;
beforeEach(() => { root = emptyRoot(); probe = path.join(root, 'spikes', '__lint_probe__'); fs.mkdirSync(probe, { recursive: true }); });
afterEach(() => removeRoot(root));
const lint = () => runScript(root, 'lint.mjs');

describe('lint scans spikes/', () => {
  it('fails on a conflict marker and a secret-looking token inside spikes/, in a temp copy only', () => {
    fs.writeFileSync(path.join(probe, 'a.mjs'), '<<<<<<< HEAD\nx\n>>>>>>> other\n');
    let r = lint();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/spikes[\\/]__lint_probe__[\\/]a\.mjs: \[conflict\]/);
    fs.writeFileSync(path.join(probe, 'a.mjs'), `const t = 'ghp_${'a'.repeat(36)}';\n`);
    r = lint();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/\[secret\]/);
    fs.rmSync(probe, { recursive: true, force: true });
    expect(lint().status).toBe(0);
    expect(fs.existsSync(path.join(realRoot, 'spikes', '__lint_probe__'))).toBe(false);
  });
  it('skips a vendored .esp32sim-src checkout inside spikes/', () => {
    const vendored = path.join(probe, '.esp32sim-src'); fs.mkdirSync(vendored, { recursive: true });
    fs.writeFileSync(path.join(vendored, 'b.mjs'), '<<<<<<< HEAD\nx\n>>>>>>> other\n');
    expect(lint().status).toBe(0);
  });
  it('without an override the scripts still check the real repo', () => {
    const r = runScript(realRoot, 'lint.mjs'); expect(r.status).toBe(0);
  });
});
