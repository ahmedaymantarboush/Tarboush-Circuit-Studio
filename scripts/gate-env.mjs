// The real gate always checks the real repository. TARBOUSH_REPO_ROOT is a test-only override (see repo-root.mjs);
// ESP32SIM_DEST and ESP32SIM_SRC move the engine install and checkout the fixture is built from (scripts/esp32sim-fixture.mjs).
// If any was inherited from the shell, remove it before any step runs so lint, ledgers, parts and the engine fixture cannot be
// redirected to something other than this checkout's own install.
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function scrubGateEnv(env) { delete env.TARBOUSH_REPO_ROOT; delete env.ESP32SIM_DEST; delete env.ESP32SIM_SRC; return env; }

// A fixture reached through a symlink cannot be loaded. The unit tests read the engine through this checkout's own
// desktop/vendor/esp32sim, and vite resolves a symlink to its real path - outside the checkout - and then refuses to load it, so
// three ESP32-C3 engine tests fail for a reason that has nothing to do with the code. Measured in a fresh worktree whose
// desktop/vendor/esp32sim was symlinked to another checkout: "Failed to load url <worktree>/desktop/vendor/esp32sim/jit.mjs
// (resolved id: <other checkout>/desktop/vendor/esp32sim/jit.mjs). Does the file exist?". The pin check passes on such a tree,
// which is what makes it worth refusing here: the failure it causes looks like a code failure.
// Returns a sentence naming the path when the install is a symlink, or null when it is a real directory or absent.
function symlinksUnder(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const entryPath = join(dir, entry.name);
    if (lstatSync(entryPath).isSymbolicLink()) found.push(entryPath);
    else if (entry.isDirectory()) symlinksUnder(entryPath, found);
  }
  return found;
}

export function fixtureSymlinkProblem(dest) {
  let stat;
  try {
    stat = lstatSync(dest);
  } catch (e) {
    if (e && e.code === 'ENOENT') return null; // no install at all: the pin check already says so
    return `${dest} cannot be read (${e?.code ?? e?.message ?? 'unknown error'}), so the gate cannot tell whether its files are real`;
  }
  if (stat.isSymbolicLink()) return `${dest} is a symlink`;
  let found;
  try {
    found = symlinksUnder(dest, []);
  } catch (e) {
    return `${dest} cannot be read (${e?.code ?? e?.message ?? 'unknown error'}), so the gate cannot tell whether its files are real`;
  }
  if (found.length) return `${found[0]} is a symlink`;
  return null;
}
