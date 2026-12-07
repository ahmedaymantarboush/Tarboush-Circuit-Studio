// Declarations for the gate's environment helpers. The typecheck reads this file, so a new export in gate-env.mjs needs a line here
// or the test that imports it fails with TS7016 before any test runs.
export function scrubGateEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function fixtureSymlinkProblem(dest: string): string | null;
