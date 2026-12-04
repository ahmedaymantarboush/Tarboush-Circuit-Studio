// @vitest-environment node
// One place decides what an engine-required test file does when it cannot run: FAIL under the gate (ESP32SIM_REQUIRED=1, set by
// scripts/gate.mjs), skip loudly with the missing piece and the remedy otherwise. Before it existed each file gated itself with a
// plain `describe.skip`, so a gate on a machine with a stale engine install reported green while those tests never ran (ledger
// gate-quiet-skips-ignore-esp32sim-required). This file also guards the skip allowlist, which is the only way an engine-required
// file may skip under the gate. Linux; the engine-required tests themselves are Linux only, other hosts UNVERIFIED.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_SKIPS, allowedSkip, allowedSkipRequirementPresent, applyDecision, describeAllowedSkip, engineDecision,
} from './helpers/engineRequired';

const ROOT = path.resolve(__dirname, '../..');
const TESTS = path.join(ROOT, 'src', '__tests__');
// A file that names one of these needs the engine, the toolchain or the installed module: it can only skip for that reason.
const ENGINE_PATH = /ESP32SIM_DIR|XTENSA_CACHE_DIR|desktop\/vendor\/esp32sim|engines\/esp32sim/;
const SKIP = /\b(describe|it|test)\.(skip|skipIf|runIf)\b/;
const testFiles = () => fs.readdirSync(TESTS).filter((f) => f.endsWith('.test.ts'));
const read = (f: string) => fs.readFileSync(path.join(TESTS, f), 'utf8');

describe('an engine-required file that cannot run fails under the gate and skips loudly outside it', () => {
  it('runs, with nothing to say, when everything it needs is there', () => {
    expect(engineDecision('x', true, 'nothing', 'n/a')).toEqual({ label: 'x', run: true, warn: null, fail: null });
  });
  it('outside the gate it skips with the missing piece and the remedy, in one line', () => {
    const d = engineDecision('esp32simWasm', false, 'the installed engine', 'Run: npm run esp32sim:fetch', false);
    expect(d.run).toBe(false);
    expect(d.fail).toBeNull();
    expect(d.warn).toBe('[esp32simWasm SKIPPED] the installed engine. Run: npm run esp32sim:fetch');
  });
  it('under the gate it FAILS instead, and says what could not run', () => {
    const d = engineDecision('esp32simWasm', false, 'the installed engine', 'Run: npm run esp32sim:fetch', true);
    expect(d.run).toBe(false);
    expect(d.warn).toBeNull();
    expect(d.fail).toBe('esp32simWasm cannot run: the installed engine. Run: npm run esp32sim:fetch');
  });
  it('the gate is what sets the flag this reads', () => {
    const gate = fs.readFileSync(path.join(ROOT, 'scripts', 'gate.mjs'), 'utf8');
    expect(gate).toContain("process.env.ESP32SIM_REQUIRED = '1'");
  });
  it('under the gate it registers exactly one failing test with the reason; outside it registers none and warns', () => {
    const made = { describe: [] as string[], it: [] as string[], failed: [] as string[] };
    const skip = () => undefined;
    const reg = {
      describe: Object.assign((n: string, f: () => void) => { made.describe.push(n); f(); }, { skip }),
      it: (n: string, f: () => void) => { made.it.push(n); f(); },
      expect: (v: boolean, m?: string) => ({ toBe: (w: boolean) => { if (v !== w) made.failed.push(String(m)); } }),
    };
    const returned = applyDecision(engineDecision('f', false, 'the engine', 'Run: npm run esp32sim:fetch', true), reg as never);
    expect(made.describe).toEqual(['f: engine-required precondition']);
    expect(made.it).toEqual(['has everything this file needs to run']);
    expect(made.failed).toEqual(['f cannot run: the engine. Run: npm run esp32sim:fetch']);
    expect(returned).toBe(skip as never);
    made.describe.length = 0; made.it.length = 0;
    const warn = console.warn; const said: string[] = []; console.warn = (m: string) => said.push(m);
    try { applyDecision(engineDecision('f', false, 'the engine', 'Run: npm run esp32sim:fetch', false), reg as never); } finally { console.warn = warn; }
    expect(made.describe).toEqual([]);
    expect(made.it).toEqual([]);
    expect(said).toEqual(['[f SKIPPED] the engine. Run: npm run esp32sim:fetch']);
  });
});

describe('the skip allowlist: the only files that may skip under the gate', () => {
  it('each entry names its file, the dependency that keeps it out, and a reason of substance', () => {
    for (const e of ALLOWED_SKIPS) {
      expect(e.reason.length, `${e.id} needs a reason for the gate`).toBeGreaterThan(40);
      expect(e.requires.name, `${e.id} needs the dependency that keeps it out`).toBeTruthy();
      expect(['env', 'path']).toContain(e.requires.kind);
      expect(fs.existsSync(path.join(TESTS, `${e.id}.test.ts`)), `${e.id}.test.ts does not exist`).toBe(true);
      expect(read(`${e.id}.test.ts`), `${e.id}.test.ts must skip through describeAllowedSkip('${e.id}')`).toContain(`describeAllowedSkip('${e.id}'`);
    }
  });
  it('no entry is stale: if the dependency it names is present the file runs, so the entry must go', () => {
    for (const e of ALLOWED_SKIPS) {
      expect(allowedSkipRequirementPresent(e), `${e.id} is on the allowlist but ${e.requires.name} is present here: remove it from ALLOWED_SKIPS (src/__tests__/helpers/engineRequired.ts) so the gate proves the file runs`).toBe(false);
    }
  });
  it('a file cannot skip on the allowlist without an entry, and an unknown id is refused', () => {
    for (const f of testFiles()) {
      if (f === 'engineRequired.test.ts') continue; // this guard file names the helper, it does not skip through it
      if (!read(f).includes('describeAllowedSkip(')) continue;
      expect(ALLOWED_SKIPS.map((e) => e.id), `${f} skips on the allowlist but has no entry`).toContain(f.replace(/\.test\.ts$/, ''));
    }
    expect(() => allowedSkip('notAListedFile')).toThrow(/may not skip quietly/);
    expect(() => describeAllowedSkip('notAListedFile')).toThrow(/may not skip quietly/);
  });
  it('every test file that can skip and needs the engine goes through this helper', () => {
    const offenders: string[] = [];
    for (const f of testFiles()) {
      const src = read(f);
      if (!ENGINE_PATH.test(src) || !SKIP.test(src)) continue;
      if (/from '\.\/helpers\/engineRequired'/.test(src)) continue;
      if (ALLOWED_SKIPS.some((e) => `${e.id}.test.ts` === f)) continue;
      offenders.push(f);
    }
    expect(offenders, 'these files can skip quietly when the engine is missing: gate them with describeEngine()/engineReady() from src/__tests__/helpers/engineRequired.ts').toEqual([]);
  });
});
