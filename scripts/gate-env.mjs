// The real gate always checks the real repository. TARBOUSH_REPO_ROOT is a test-only override (see repo-root.mjs);
// ESP32SIM_DEST and ESP32SIM_SRC move the engine install and checkout the fixture is built from (scripts/esp32sim-fixture.mjs).
// If any was inherited from the shell, remove it before any step runs so lint, ledgers, parts and the engine fixture cannot be
// redirected to something other than this checkout's own install.
export function scrubGateEnv(env) { delete env.TARBOUSH_REPO_ROOT; delete env.ESP32SIM_DEST; delete env.ESP32SIM_SRC; return env; }
