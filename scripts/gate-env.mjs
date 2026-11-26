// The real gate always checks the real repository. TARBOUSH_REPO_ROOT is a test-only override (see repo-root.mjs);
// if it was inherited from the shell, remove it before any step runs so lint, ledgers and parts cannot be redirected.
export function scrubGateEnv(env) { delete env.TARBOUSH_REPO_ROOT; return env; }
