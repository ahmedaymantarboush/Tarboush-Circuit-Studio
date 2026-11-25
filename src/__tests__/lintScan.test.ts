import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const tmp = path.join(root, 'spikes', '__lint_probe__');
const lint = () => spawnSync(process.execPath, [path.join(root, 'scripts/lint.mjs')], { cwd: root, encoding: 'utf8' });

describe('lint scans spikes/', () => {
  it('fails on a conflict marker and a secret-looking token inside spikes/', () => {
    fs.mkdirSync(tmp, { recursive: true });
    try {
      fs.writeFileSync(path.join(tmp, 'a.mjs'), '<<<<<<< HEAD\nx\n>>>>>>> other\n');
      let r = lint();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/spikes[\\/]__lint_probe__[\\/]a\.mjs: \[conflict\]/);
      fs.writeFileSync(path.join(tmp, 'a.mjs'), `const t = 'ghp_${'a'.repeat(36)}';\n`);
      r = lint();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/\[secret\]/);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    expect(lint().status).toBe(0);
  });
  it('skips a vendored .esp32sim-src checkout inside spikes/', () => {
    const vendored = path.join(tmp, '.esp32sim-src');
    fs.mkdirSync(vendored, { recursive: true });
    try {
      fs.writeFileSync(path.join(vendored, 'b.mjs'), '<<<<<<< HEAD\nx\n>>>>>>> other\n');
      expect(lint().status).toBe(0);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});
