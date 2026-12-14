// Two small pieces of the gate's own plumbing, kept here so they can be held by a case: the sha argument in either form the
// two scripts get typed with, and the log `npm run gate` writes so its verdict can be re-read. gate.mjs and
// check-gate-log.mjs are the callers; src/__tests__/gatePrintLog.test.ts is what fails when either stops working.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The sha a caller asked about, from `check-gate-log.mjs <sha>` or `check-gate-log.mjs --sha <sha>`.
 * Returns { sha } or { error } - never throws, so the caller decides what to print.
 */
export function parseShaArg(argv) {
  const flagAt = argv.indexOf('--sha');
  const sha = flagAt >= 0 ? argv[flagAt + 1] : argv[0];
  if (flagAt >= 0 && !sha) return { error: '--sha needs a value, e.g. node scripts/check-gate-log.mjs --sha 9d0a1eac3' };
  if (!sha) return { error: 'name a sha, e.g. node scripts/check-gate-log.mjs 9d0a1eac3 (or --sha 9d0a1eac3)' };
  return { sha };
}

/** Where a printing run's log lives for a sha. */
export function printLogPath(root, sha) {
  return join(root, '.cache', 'gate', sha, 'npm-run-gate.log');
}

/** What `npm run gate` wrote: the sha it ran on, when, which parts, and the lines it printed. */
export function writePrintLog(root, sha, { only, lines, at = new Date().toISOString() }) {
  const file = printLogPath(root, sha);
  mkdirSync(join(root, '.cache', 'gate', sha), { recursive: true });
  writeFileSync(file, `sha ${sha}\n${at}\n${only ? `part ${only}` : 'parts all'}\n${lines.join('\n')}\n`);
  return file;
}

/** The log for a sha, or null when there is none. */
export function readPrintLog(root, sha) {
  try {
    return readFileSync(printLogPath(root, sha), 'utf8');
  } catch {
    return null;
  }
}
