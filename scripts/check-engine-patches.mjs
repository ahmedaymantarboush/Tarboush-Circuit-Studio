// Does the pinned engine build from its pin? Applies every patch in pin.json, IN ORDER, to a clean checkout of the pinned
// commit and fails if any of them does not apply. This exists because a patch can match its recorded sha256 and still be
// unappliable: the digest proves the file has not changed, not that it works. Two patches that both edit the same hunk (0002
// once carried patch 0001's wasm/src/lib.rs hunks) pass every digest check and die on a fresh install, because `git apply` is
// all-or-nothing where a lenient local `patch -N` silently skips the duplicate.
//
// Needs a local clone of the engine (ESP32SIM_DIR). Uses a throwaway worktree at the pinned commit; nothing in that checkout
// is touched. Pass --build to also compile the wasm module (slow, needs the rust toolchain and the wasm rustflags).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validatePin } from './esp32sim-lib.mjs';

const engine = process.env.ESP32SIM_DIR;
if (!engine || !fs.existsSync(path.join(engine, '.git'))) {
  console.error('check-engine-patches: set ESP32SIM_DIR to a local clone of the pinned engine');
  process.exit(2);
}
const pin = validatePin(JSON.parse(fs.readFileSync('engines/esp32sim/pin.json', 'utf8')));
const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-pin-'));
const run = (cmd, args, cwd = wt) => execFileSync(cmd, args, { cwd, stdio: 'pipe', timeout: 300_000 });
let ok = true;
try {
  run('git', ['worktree', 'add', '-f', '--detach', wt, pin.commit], engine);
  for (const p of pin.patches) {
    const file = path.resolve('engines/esp32sim', p.file);
    try {
      // check first, so the failure names the patch instead of leaving a half-applied tree
      run('git', ['apply', '--check', '--whitespace=nowarn', file]);
      run('git', ['apply', '--whitespace=nowarn', file]);
      console.log(`applies: ${p.file}`);
    } catch (e) {
      ok = false;
      const msg = String(e.stderr ?? e.message).trim().split('\n').slice(0, 4).join(' | ');
      console.error(`DOES NOT APPLY on top of the patches before it: ${p.file} (${msg})`);
      break;
    }
  }
  if (ok && process.argv.includes('--build')) {
    try {
      run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'esp32sim-wasm']);
      console.log('builds: esp32sim-wasm');
    } catch (e) {
      ok = false;
      console.error(`does not build: ${String(e.stderr ?? e.message).trim().split('\n').slice(-3).join(' | ')}`);
    }
  }
} finally {
  try { run('git', ['worktree', 'remove', '--force', wt], engine); } catch { /* best effort */ }
  try { fs.rmSync(wt, { recursive: true, force: true }); } catch { /* best effort */ }
}
if (!ok) process.exit(1);
console.log(`engine pin ok: ${pin.patches.length} patch(es) apply in order on ${pin.commit.slice(0, 12)}`);
