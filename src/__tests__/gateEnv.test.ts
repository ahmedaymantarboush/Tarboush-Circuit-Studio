import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { emptyRoot, realRoot, removeRoot } from './helpers/repoFixture';

let fake = '';
afterEach(() => { if (fake) removeRoot(fake); fake = ''; });
// What gate.mjs does: scrub first, then spawn the steps with the inherited environment.
const script = (u: string) => `import { scrubGateEnv } from ${JSON.stringify(u)}; scrubGateEnv(process.env); import { spawnSync } from 'node:child_process'; const r = spawnSync(process.execPath, ['scripts/lint.mjs'], { stdio: 'inherit' }); process.exit(r.status);`;

describe('the real gate cannot be redirected by an inherited TARBOUSH_REPO_ROOT', () => {
  it('scrubGateEnv removes the override, nothing else', async () => {
    const { scrubGateEnv } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts/gate-env.mjs'));
    const env: Record<string, string> = { TARBOUSH_REPO_ROOT: '/tmp/x', ESP32SIM_DEST: '/tmp/d', ESP32SIM_SRC: '/tmp/s', ESP32SIM_DIR: '/keep', PATH: '/bin', HOME: '/h' };
    // the engine install and checkout the fixture is built from cannot be redirected either; ESP32SIM_DIR is set by the gate itself after the scrub
    scrubGateEnv(env); expect(env).toEqual({ ESP32SIM_DIR: '/keep', PATH: '/bin', HOME: '/h' });
  });
  it('with the variable set to a tree that would fail lint, the gate-style run still checks the REAL tree', () => {
    fake = emptyRoot(); fs.mkdirSync(path.join(fake, 'spikes'), { recursive: true });
    fs.writeFileSync(path.join(fake, 'spikes/bad.mjs'), '<<<<<<< HEAD\nx\n>>>>>>> other\n');
    const env = { ...process.env, TARBOUSH_REPO_ROOT: fake };
    const unscrubbed = spawnSync(process.execPath, ['scripts/lint.mjs'], { cwd: realRoot, env, encoding: 'utf8' });
    expect(unscrubbed.status).toBe(1); // the override works when it is meant to
    const url = 'file://' + path.join(realRoot, 'scripts/gate-env.mjs');
    const scrubbed = spawnSync(process.execPath, ['--input-type=module', '-e', script(url)], { cwd: realRoot, env, encoding: 'utf8' });
    expect(scrubbed.status).toBe(0); expect(scrubbed.stdout).toContain('lint: clean');
  });
  it('gate.mjs scrubs before it runs any step', () => {
    const src = fs.readFileSync(path.join(realRoot, 'scripts/gate.mjs'), 'utf8');
    const scrub = src.indexOf('scrubGateEnv(process.env)'); expect(scrub).toBeGreaterThan(-1);
    expect(scrub).toBeLessThan(src.indexOf('spawnSync(cmd'));
  });
});
