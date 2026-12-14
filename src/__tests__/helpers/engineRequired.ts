// The one place an engine-required test file asks what to do when it cannot run. Not being able to run is a FAILURE under the
// gate (ESP32SIM_REQUIRED=1, set by scripts/gate.mjs) and a loud SKIP, with the missing piece and the remedy, otherwise.
//
//   const d = describeEngine('esp32simWasm', ok, 'the installed engine (desktop/vendor/esp32sim)', 'Run: npm run esp32sim:fetch');
//   const t = itEngine('esp32simWorkerSide', ok, '...', '...');   // one test inside a suite that otherwise runs
//
// Why it exists: files gated themselves with `const d = ok ? describe : describe.skip`, which ignores the flag, so a gate run on a
// machine with a missing or stale engine install reported green while those tests never ran (ledger row
// gate-quiet-skips-ignore-esp32sim-required, observed 2026-12-04).
//
// The allowlist below is the only way an engine-required file may skip under the gate: one entry per file, each naming the
// dependency that keeps it out and the reason the gate cannot provide it. engineRequired.test.ts fails on an entry without a
// reason, an entry whose dependency is present (so the file would run and the entry is stale), a file that skips on the allowlist
// without an entry, and an engine-required file that can skip without going through this helper.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/** True under the gate (scripts/gate.mjs sets it before any step) and in docs/LOCAL-CI.md's remedy. */
export const ENGINE_REQUIRED = process.env.ESP32SIM_REQUIRED === '1';

export type AllowedSkip = {
  /** the test file's basename without .test.ts */
  id: string;
  /** the dependency that keeps the file out: an environment variable that must be set, a path from the repo root, or a
   * program name that must be runnable from PATH */
  requires: { kind: 'env' | 'path' | 'onPath'; name: string };
  /** further dependencies that each satisfy the entry on their own; the skip message names every one of them */
  alsoAccepted?: { kind: 'env' | 'path' | 'onPath'; name: string }[];
  /** further conditions the file's real tests need, as data so the skip message is always true: a platform, and paths from the repo root */
  needs?: { platform?: NodeJS.Platform; paths?: string[] };
  /** why the gate cannot provide it. Short entries are refused. */
  reason: string;
  /** the known-gaps ledger row that records the coverage this skip costs; it must exist and stay open */
  ledger: string;
};

export const ALLOWED_SKIPS: AllowedSkip[] = [
  {
    id: 'esp32simDebugOldWasm',
    requires: { kind: 'env', name: 'ESP32SIM_OLD_WASM' },
    ledger: 'gate-allowlist-debug-old-wasm-not-run',
    reason: 'needs a kept copy of the older engine build (ESP32SIM_OLD_WASM) to prove the six debug exports are absent from it; the gate has exactly one engine build, the pin, and keeps no older module',
  },
  {
    id: 'arduinoBuildRuns',
    requires: { kind: 'env', name: 'STUDIO_TOOL_ARDUINO_CLI' },
    // Also enough on its own: an arduino-cli a person installed and left on PATH. The file's header promises either, and a
    // person who installs the toolchain has no reason to have heard of the variable - so the guard reads the environment
    // the way the sentence does. The env var stays the explicit way, and the gate sets it.
    alsoAccepted: [{ kind: 'onPath', name: 'arduino-cli' }],
    ledger: 'gate-allowlist-arduino-build-runs-toolchain-absent',
    reason: 'proves a built Blink runs on the AVR engine end to end, which needs a real arduino-cli with the arduino:avr core installed; the gate neither installs a toolchain nor ships one (the app never downloads one either), so on a machine without it the build half of the chain cannot run - the erased-image control in the same file runs everywhere and needs nothing. Where arduino-cli is there, through the variable or on PATH, the case runs: the gate machine has arduino-cli 1.6.0 and exports the variable, and it passes there',
  },
  {
    id: 'electronFuses',
    requires: { kind: 'path', name: 'desktop/node_modules/@electron/fuses' },
    needs: { platform: 'linux', paths: ['desktop/node_modules/electron/dist/electron'] },
    ledger: 'gate-allowlist-electron-fuses-real-binary-not-run',
    reason: 'the real-binary fuse cases flip a copy of the installed Electron executable, which needs desktop/node_modules (electron and @electron/fuses); the gate does not install the desktop dependencies, and scripts/check-fuses.mjs checks a packed build instead',
  },
];

export type Decision = { label: string; run: boolean; warn: string | null; fail: string | null };

/**
 * What to do about a file whose dependencies are (or are not) there. Pure: no registration, no printing.
 * @param missing what is absent, in prose (the piece the person has to fix)
 * @param hint the remedy, usually the command that installs it
 */
export function engineDecision(label: string, ready: boolean, missing: string, hint: string, required = ENGINE_REQUIRED): Decision {
  if (ready) return { label, run: true, warn: null, fail: null };
  const why = `${missing}. ${hint}`;
  if (!required) return { label, run: false, warn: `[${label} SKIPPED] ${why}`, fail: null };
  return { label, run: false, warn: null, fail: `${label} cannot run: ${why}` };
}

type Registrar = { describe: any; it: any; expect: any };
const registrar: Registrar = { describe, it, expect };

/**
 * Applies a decision: warns outside the gate, registers one failing test under it, and returns the describe to use (the real one
 * when the file can run, describe.skip otherwise, so the rest of the file does not run against nothing).
 */
export function applyDecision(d: Decision, reg: Registrar = registrar): any {
  if (d.warn) console.warn(d.warn);
  if (d.fail) {
    reg.describe(`${d.label}: engine-required precondition`, () => {
      reg.it('has everything this file needs to run', () => {
        reg.expect(false, d.fail).toBe(true);
      });
    });
  }
  return d.run ? reg.describe : reg.describe.skip;
}

/** `const d = describeEngine(label, ok, missing, hint)` then `d('suite', ...)`, as the files did with `ok ? describe : describe.skip`. */
export function describeEngine(label: string, ready: boolean, missing: string, hint: string): typeof describe {
  return applyDecision(engineDecision(label, ready, missing, hint)) as typeof describe;
}

/** `const t = itEngine(label, ok, missing, hint); t('a test', ...)`: the same for single tests inside a suite that otherwise runs. */
export function itEngine(label: string, ready: boolean, missing: string, hint: string): typeof it {
  const d = engineDecision(label, ready, missing, hint);
  if (d.warn) console.warn(d.warn);
  if (d.fail) applyDecision(d);
  return (d.run ? it : it.skip) as unknown as typeof it;
}

const repoRoot = () => path.resolve(__dirname, '../../..');

/** The allowlist entry for `id`, or a loud refusal: an engine-required file may not skip without one. */
export function allowedSkip(id: string): AllowedSkip {
  const e = ALLOWED_SKIPS.find((x) => x.id === id);
  if (!e) {
    throw new Error(`"${id}" may not skip quietly: add it to ALLOWED_SKIPS in src/__tests__/helpers/engineRequired.ts with the dependency that keeps it out and the reason, or gate it with describeEngine()/engineReady()`);
  }
  return e;
}

/** True when the dependency an allowlisted file names is present here, which makes its entry stale. */
/**
 * A regular file this platform can execute, judged by the same rule the product's own resolver uses (server/tools.mjs
 * isExecutable). X_OK on its own is true for a searchable directory, so a directory called arduino-cli on PATH used to
 * count as an installed toolchain here while the resolver refused it: the guard and the resolver have to agree about what
 * "installed" means, or one of them is telling somebody a different story about their machine.
 */
function isExecutableFile(p: string): boolean {
  try {
    if (!fs.statSync(p).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function exeNames(exe: string): string[] {
  return process.platform === 'win32' ? [`${exe}.exe`, `${exe}.cmd`, `${exe}.bat`, exe] : [exe];
}

function firstExecutableIn(dirs: string[], exe: string): string | null {
  for (const d of dirs) for (const n of exeNames(exe)) {
    const p = path.join(d, n);
    if (isExecutableFile(p)) return p;
  }
  return null;
}

/**
 * Where the product itself would find a tool, in the product's own order (server/tools.mjs resolveTool): a saved
 * override from tools.local.json, then the STUDIO_TOOL_<ID> variable, then a bundled copy under vendor/tools/<id>, then
 * PATH. The guard has to read all four, not two: with a path set in the app, or a portable copy dropped in vendor/tools,
 * the app finds arduino-cli and this file used to say "dependency absent" and skip - coverage that was quietly missing
 * rather than a false green. A parity case in engineRequired.test.ts holds the two answers equal on every way in.
 */
function resolvedFrom(root: string, name: string): string | null {
  let override: string | undefined;
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(root, 'tools.local.json'), 'utf8')) as Record<string, string>;
    override = saved?.[name];
  } catch {
    override = undefined;
  }
  if (override) return isExecutableFile(override) ? override : null; // a saved override that no longer works is not a fallback
  const envVal = process.env[`STUDIO_TOOL_${name.toUpperCase().replace(/-/g, '_')}`];
  if (envVal && isExecutableFile(envVal)) return envVal;
  const base = path.join(root, 'vendor', 'tools', name);
  const bundled = firstExecutableIn([path.join(base, 'bin'), base], name);
  if (bundled) return bundled;
  return firstExecutableIn((process.env.PATH ?? '').split(path.delimiter).filter(Boolean), name);
}

/** Is one requirement met on this machine? An onPath requirement is met when the product could find the program. */
function requirementMet(r: { kind: 'env' | 'path' | 'onPath'; name: string }, root: string): boolean {
  if (r.kind === 'env') return !!process.env[r.name];
  if (r.kind === 'path') return fs.existsSync(path.join(root, r.name));
  return resolvedFrom(root, r.name) !== null;
}

/** How a requirement reads in a skip message: the variable name, the repo path, or the program and where it was looked for. */
function requirementText(r: { kind: 'env' | 'path' | 'onPath'; name: string }): string {
  return r.kind === 'onPath' ? `${r.name} on PATH` : r.name;
}

export function allowedSkipRequirementPresent(e: AllowedSkip, root = repoRoot()): boolean {
  return [e.requires, ...(e.alsoAccepted ?? [])].some((r) => requirementMet(r, root));
}

/** What is unmet on this machine for an entry, as sentences; empty means the file's real tests run. */
export function allowedSkipUnmet(e: AllowedSkip, root = repoRoot(), platform: NodeJS.Platform = process.platform): string[] {
  const out: string[] = [];
  if (!allowedSkipRequirementPresent(e, root)) {
    out.push(`dependency absent: ${[e.requires, ...(e.alsoAccepted ?? [])].map(requirementText).join(' or ')}`);
  }
  for (const rel of e.needs?.paths ?? []) if (!fs.existsSync(path.join(root, rel))) out.push(`needs ${rel}`);
  if (e.needs?.platform && e.needs.platform !== platform) out.push(`needs platform ${e.needs.platform} (this machine: ${platform})`);
  return out;
}

export type AllowedVerdict = { kind: 'run' | 'skip' | 'fail'; message: string };

/**
 * What an allowlisted file does on this machine. Run when every condition is met. Under the gate (`required`), a machine that has the
 * dependency and the right platform but lacks a needed path is half installed: that FAILS, it does not skip. Anything else unmet
 * (absent dependency, other platform) is a loud skip that names exactly what is unmet.
 */
export function allowedSkipVerdict(e: AllowedSkip, root = repoRoot(), platform: NodeJS.Platform = process.platform, required = ENGINE_REQUIRED): AllowedVerdict {
  const unmet = allowedSkipUnmet(e, root, platform);
  if (!unmet.length) return { kind: 'run', message: '' };
  const depPresent = allowedSkipRequirementPresent(e, root);
  const platformOk = !e.needs?.platform || e.needs.platform === platform;
  const missingPaths = (e.needs?.paths ?? []).filter((rel) => !fs.existsSync(path.join(root, rel)));
  if (required && depPresent && platformOk && missingPaths.length) {
    return { kind: 'fail', message: `${e.requires.name} is installed but ${missingPaths.join(', ')} is missing: run the desktop install with scripts (npm ci in desktop/, without --ignore-scripts), or the gate cannot run ${e.id}` };
  }
  return { kind: 'skip', message: `[${e.id} SKIPPED - on the allowlist] ${e.reason} Unmet: ${unmet.join('; ')}.` };
}

/**
 * For the files on the allowlist: runs, skips loudly, or (half-installed gate machine) registers one failing test. A file never passes
 * its own `ready`: the entry carries every condition, so the message cannot claim a dependency is absent when it is present.
 */
export function describeAllowedSkip(id: string, root?: string, platform?: NodeJS.Platform, required?: boolean): typeof describe {
  const e = allowedSkip(id);
  const v = allowedSkipVerdict(e, root, platform, required);
  if (v.kind === 'run') return describe;
  if (v.kind === 'fail') return ((name: string) => describe(name, () => { it(v.message, () => { throw new Error(v.message); }); })) as unknown as typeof describe;
  console.warn(v.message);
  return describe.skip as unknown as typeof describe;
}
