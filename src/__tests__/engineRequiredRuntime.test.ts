// @vitest-environment node
// The runtime control behind engineRequired.test.ts. A text scan can be fooled by a spelling nobody thought of; this cannot. It runs
// every engine-dependent test file once with the engine and the toolchain HIDDEN (ESP32SIM_DIR and XTENSA_CACHE_DIR at empty folders)
// under ESP32SIM_REQUIRED=1, as the gate does, and demands that each file that reads them FAILS at least one test, that the total of
// failures is not below a floor, and that a floor of tests still ran. A file that quietly passes, or skips, without the engine is
// caught here whatever its source looks like. Linux; other hosts UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALLOWED_SKIPS } from './helpers/engineRequired';

const ROOT = path.resolve(__dirname, '../..');
const TESTS = path.join(ROOT, 'src', '__tests__');
// gatePlan.test.ts only names ESP32SIM_DIR in the plan text it checks; its itEngine is about the gate script, not the engine.
const SELF = ['gatePlan.test.ts', 'engineRequired.test.ts', 'engineRequiredRuntime.test.ts', 'esp32simFixture.test.ts'];
// Any test file that reads the engine, the toolchain or the install: found by what it reads, not by what it imports, so a new file that
// skips by a spelling the scan misses is still run here.
const READS = /ESP32SIM_DIR|XTENSA_CACHE_DIR|desktop\/vendor\/esp32sim|engines\/esp32sim|esp32sim\.wasm|helpers\/engineRequired/;
const allowed = new Set(ALLOWED_SKIPS.map((e) => `${e.id}.test.ts`));
const files = fs.readdirSync(TESTS).filter((f) => f.endsWith('.test.ts') && !SELF.includes(f) && !allowed.has(f) && READS.test(fs.readFileSync(path.join(TESTS, f), 'utf8')));
// Every file that reads the engine must go red with it hidden, or be listed here with the reason it does not depend on the installed engine.
const EXEMPT: Record<string, string> = {
  'esp32s3EngineCard.test.ts': 'reads engines/esp32sim/pin.json, which is tracked in the repo, not the installed engine',
  'esp32simEngineLib.test.ts': 'tests the install library on temp folders it builds itself',
  'esp32simIpc.test.ts': 'tests the IPC loader on a temp engine folder it builds; its one real-engine make step carries an early-return pragma',
  'esp32simPinBridge.test.ts': 'runs the pin-bridge fault on a built-in fake, deliberately engine-free (its own comment says it runs everywhere)',
  'esp32simRomIpc.test.ts': 'tests ROM loading on temp folders; pin.json is the tracked repo file',
  'esp32simWeb.test.ts': 'tests the web install check on a temp folder it builds',
  'esp32simWebStack.test.ts': 'serves a temp root it builds with stand-in engine files',
  'gateDumpGuard.test.ts': 'writes its own pin.json and install.json in temp roots, so it passes with the engine hidden',
  'gateEnv.test.ts': 'checks env scrubbing on literal strings; names ESP32SIM_DIR only as data',
  'ledgerEvidenceResolution.test.ts': 'checks ledger evidence path resolution; names the install.json path as data',
  'sourcesLedgerExternalTool.test.ts': 'checks the shipping scan on temp trees; names XTENSA_CACHE_DIR as data',
  'packagedLicences.test.ts': 'reads the licence texts as data: tracked files in engines/esp32sim/ and desktop/build/, not the installed engine',
};
const NEEDS_DIR = files.filter((f) => !(f in EXEMPT));
// Measured with the engine hidden (2026-12-04): 14 to 15 files red depending on load. Floors, not equalities; every file that reads the dir is separately required red above.
const FLOOR_RED_FILES = 12;
const FLOOR_PASSED = 150;

describe('engine hidden under ESP32SIM_REQUIRED=1: the engine-dependent files go red, they do not pass or skip', () => {
  it('every file that reads ESP32SIM_DIR or the toolchain fails at least one test, and enough tests still ran', () => {
    const hidden = fs.mkdtempSync(path.join(os.tmpdir(), 'hidden-engine-'));
    const out = path.join(hidden, 'report.json');
    try {
      const r = spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${out}`, ...files.map((f) => path.join('src/__tests__', f))], {
        cwd: ROOT, encoding: 'utf8', timeout: 100_000,
        env: { ...process.env, ESP32SIM_DIR: path.join(hidden, 'no-engine'), ESP32SIM_DEST: path.join(hidden, 'no-install'), XTENSA_CACHE_DIR: path.join(hidden, 'no-toolchain'), ESP32SIM_REQUIRED: '1', ESP32SIM_RUNTIME_CONTROL: '1' },
      });
      expect(fs.existsSync(out), `the hidden-engine run produced no report: ${String(r.stderr).slice(0, 400)}`).toBe(true);
      const rep = JSON.parse(fs.readFileSync(out, 'utf8')) as { numPassedTests: number; numFailedTests: number; testResults: { name: string; assertionResults: { status: string }[] }[] };
      const redOf = (f: string) => rep.testResults.find((t) => t.name.endsWith(f))?.assertionResults.filter((a) => a.status === 'failed').length ?? 0;
      const quiet = NEEDS_DIR.filter((f) => redOf(f) === 0);
      expect(quiet, 'these files read the engine yet reported no failed test with it hidden: they pass or skip without it').toEqual([]);
      const red = files.filter((f) => redOf(f) > 0).length;
      expect(red, 'files turned red by hiding the engine').toBeGreaterThanOrEqual(FLOOR_RED_FILES);
      expect(rep.numFailedTests, 'failed tests').toBeGreaterThanOrEqual(FLOOR_RED_FILES);
      expect(rep.numPassedTests, 'tests that still ran (the engine-independent half of these files)').toBeGreaterThanOrEqual(FLOOR_PASSED);
    } finally { fs.rmSync(hidden, { recursive: true, force: true }); }
  }, 110_000);

  it('the exemption list is current: every entry names a file that still reads the engine, with a written reason', () => {
    for (const [f, why] of Object.entries(EXEMPT)) {
      expect(files, f).toContain(f); expect(why.length, f).toBeGreaterThanOrEqual(20);
      // the reason must say what the file reads INSTEAD of the installed engine
      expect(why, `${f}: the reason must name what it reads instead (temp folder, pin.json, literal string or data, built-in fake)`).toMatch(/temp|pin\.json|literal|as data|fake|stand-in/i);
    }
  });

  it('the exemption list is pinned: adding or removing a file is a second, deliberate edit here', () => {
    expect(Object.keys(EXEMPT).sort()).toEqual([
      'esp32s3EngineCard.test.ts', 'esp32simEngineLib.test.ts', 'esp32simIpc.test.ts', 'esp32simPinBridge.test.ts', 'esp32simRomIpc.test.ts',
      'esp32simWeb.test.ts', 'esp32simWebStack.test.ts', 'gateDumpGuard.test.ts', 'gateEnv.test.ts', 'ledgerEvidenceResolution.test.ts', 'packagedLicences.test.ts', 'sourcesLedgerExternalTool.test.ts',
    ]);
  });

  it('MUTANT: a file that reads the engine and passes without it is reported quiet', () => {
    // the control's own logic, on a made-up report: a file with no failed test is in `quiet`
    const redOf = (rep: { name: string; assertionResults: { status: string }[] }[], f: string) => rep.find((t) => t.name.endsWith(f))?.assertionResults.filter((a) => a.status === 'failed').length ?? 0;
    const rep = [{ name: '/x/newEngine.test.ts', assertionResults: [{ status: 'passed' }, { status: 'skipped' }] }];
    expect(['newEngine.test.ts'].filter((f) => redOf(rep, f) === 0)).toEqual(['newEngine.test.ts']);
    expect(['missing.test.ts'].filter((f) => redOf(rep, f) === 0)).toEqual(['missing.test.ts']);
  });
});
