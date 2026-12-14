// The gate's own plumbing has two pieces that used to be held by memory rather than by a case: the sha argument in the two
// forms callers type it, and the log `npm run gate` writes so its verdict can be re-read. These cases hold the functions
// themselves. The write path as gate.mjs actually performs it is held by a real run in gateModuleClosure.test.ts: a source
// regex here stood in for it until 2026-12-14, and a reviewer wrapped the call in `if (false)` and watched all six stay green.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(__dirname, '../..');
const load = async () => (await import(pathToFileURL(path.join(root, 'scripts/gate-print-log.mjs')).href)) as any;

describe('the sha argument in both forms', () => {
  it('positional and --sha resolve to the same sha, which is what a caller typing either needs', async () => {
    const { parseShaArg } = await load();
    expect(parseShaArg(['9d0a1eac3'])).toEqual({ sha: '9d0a1eac3' });
    expect(parseShaArg(['--sha', '9d0a1eac3'])).toEqual({ sha: '9d0a1eac3' });
    expect(parseShaArg(['--sha', '9d0a1eac3']), 'the two forms agree').toEqual(parseShaArg(['9d0a1eac3']));
  });

  it('a missing sha is an error with the remedy, in both forms', async () => {
    const { parseShaArg } = await load();
    expect(parseShaArg([]).error).toMatch(/name a sha/);
    expect(parseShaArg(['--sha']).error).toMatch(/--sha needs a value/);
  });

  it('the checker and the printer both go through it, so neither can drift back to reading argv by hand', () => {
    const checker = fs.readFileSync(path.join(root, 'scripts/check-gate-log.mjs'), 'utf8');
    expect(checker, 'check-gate-log.mjs parses through parseShaArg').toMatch(/parseShaArg\(process\.argv\.slice\(2\)\)/);
    expect(checker, 'and no longer indexes process.argv itself').not.toMatch(/process\.argv\[2\]/);
  });
});

describe("the names a part's records are given", () => {
  const loadNames = async () => (await import(pathToFileURL(path.join(root, 'scripts/gate-run-names.mjs')).href)) as any;

  it('run 1 says it is run 1, because a bare name is the older run in a directory holding two attempts', async () => {
    const { logName, stampName } = await loadNames();
    expect(logName('static', 1)).toBe('static.run1.log');
    expect(stampName('static', 1)).toBe('static.stamp.run1.json');
    expect(logName('static', 1), 'never the bare name that made attempt 1 look like the verdict').not.toBe('static.log');
  });

  it('every run names its run, for every part', async () => {
    const { logName, stampName } = await loadNames();
    for (const part of ['static', 'unit-1', 'unit-2', 'engine']) {
      for (const run of [1, 2, 3]) {
        expect(logName(part, run), `${part} run ${run}`).toMatch(new RegExp(`^${part}\\.run${run}\\.log$`));
        expect(stampName(part, run), `${part} run ${run}`).toMatch(new RegExp(`^${part}\\.stamp\\.run${run}\\.json$`));
      }
    }
  });
});

describe('the log npm run gate writes', () => {
  it('lands under .cache/gate/<sha>/ with the sha, the parts and the verdict lines', async () => {
    const { writePrintLog, readPrintLog, printLogPath } = await load();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-print-'));
    try {
      const file = writePrintLog(tmp, 'abc1234', { only: undefined, lines: ['PASS  lint (1.2s)', 'GATE PASSED'] });
      expect(file).toBe(printLogPath(tmp, 'abc1234'));
      expect(fs.existsSync(file), 'the file is where the checker looks for it').toBe(true);
      const body = readPrintLog(tmp, 'abc1234')!;
      expect(body).toContain('sha abc1234');
      expect(body).toContain('parts all');
      expect(body).toContain('GATE PASSED');
      const part = writePrintLog(tmp, 'abc1234', { only: 'static', lines: ['GATE PART PASSED: static'] });
      expect(fs.readFileSync(part, 'utf8')).toContain('part static');
      expect(readPrintLog(tmp, 'nosuchsha'), 'no log is null, which is the branch the checker takes').toBeNull();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('the checker reads a printing-run log and calls it what it is rather than "no gate summary"', () => {
    const checker = fs.readFileSync(path.join(root, 'scripts/check-gate-log.mjs'), 'utf8');
    expect(checker).toMatch(/readPrintLog\(pkgRoot, want\)/);
    expect(checker).toMatch(/printing run only/);
  });
});
