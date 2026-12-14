// @vitest-environment node
// One place decides what an engine-required test file does when it cannot run: FAIL under the gate (ESP32SIM_REQUIRED=1, set by
// scripts/gate.mjs), skip loudly with the missing piece and the remedy otherwise. Before it existed each file gated itself with a
// plain `describe.skip`, so a gate on a machine with a stale engine install reported green while those tests never ran (ledger
// gate-quiet-skips-ignore-esp32sim-required). This file also guards the skip allowlist, which is the only way an engine-required
// file may skip under the gate. Linux; the engine-required tests themselves are Linux only, other hosts UNVERIFIED.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  ALLOWED_SKIPS, allowedSkip, allowedSkipRequirementPresent, allowedSkipVerdict, applyDecision, describeAllowedSkip, engineDecision,
} from './helpers/engineRequired';
import { EARLY_RETURN_PRAGMA, allowedSkipUseProblems, rawSkipProblems } from './helpers/skipGuard';

const ROOT = path.resolve(__dirname, '../..');
const TESTS = path.join(ROOT, 'src', '__tests__');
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
  it('is exactly these three files: adding one is a deliberate edit of this line, not only of the list', () => {
    expect(ALLOWED_SKIPS.map((e) => e.id).sort()).toEqual(['arduinoBuildRuns', 'electronFuses', 'esp32simDebugOldWasm']);
  });
  const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/ledgers/known-gaps.json'), 'utf8')).entries as { id: string; status: string }[];
  it('each entry names its file, a dependency of a real shape that its own file reads, a reason, and an open ledger row', () => {
    for (const e of ALLOWED_SKIPS) {
      expect(e.reason.length, `${e.id} needs a reason for the gate`).toBeGreaterThan(40);
      expect(fs.existsSync(path.join(TESTS, `${e.id}.test.ts`)), `${e.id}.test.ts does not exist`).toBe(true);
      const src = read(`${e.id}.test.ts`);
      expect(src, `${e.id}.test.ts must skip through describeAllowedSkip('${e.id}')`).toContain(`describeAllowedSkip('${e.id}'`);
      if (e.requires.kind === 'env') {
        expect(e.requires.name, `${e.id}: an env name is UPPER_SNAKE`).toMatch(/^[A-Z][A-Z0-9_]{2,}$/);
        expect(src, `${e.id}.test.ts never reads ${e.requires.name}: a misspelled dependency would never be seen as present`).toContain(e.requires.name);
      } else {
        const segs = e.requires.name.split('/');
        expect(e.requires.name, `${e.id}: a path is relative to the repo, without ..`).toMatch(/^[\w@.-]+(\/[\w@.-]+)*$/);
        expect(segs.includes('..') || path.isAbsolute(e.requires.name), `${e.id}: a path stays inside the repo`).toBe(false);
        expect(fs.existsSync(path.join(ROOT, segs[0])), `${e.id}: the top folder ${segs[0]} does not exist in the repo`).toBe(true);
        for (const seg of segs) expect(src, `${e.id}.test.ts never mentions "${seg}" of ${e.requires.name}`).toContain(seg);
      }
      const row = ledger.find((r) => r.id === e.ledger);
      expect(row, `${e.id}: ledger row "${e.ledger}" is not in docs/ledgers/known-gaps.json`).toBeTruthy();
      expect(row!.status, `${e.id}: the ledger row ${e.ledger} must stay open while the file skips under the gate`).toBe('open');
    }
  });
  // The old "no entry is stale" test asserted the dependency is absent on the machine, so develop's gate went red on any machine that had
  // installed it. What must hold on EVERY machine is the behaviour, and the file may not override it: a file does not pass its own `ready`,
  // the entry carries every condition as data (platform, extra paths), so the skip message always names what is really missing.
  it('an entry follows the machine: every condition met means the file RUNS, any unmet one skips and names exactly that (never the reverse)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-'));
    const warn = console.warn; const said: string[] = []; console.warn = (m: string) => { said.push(String(m)); };
    try {
      for (const e of ALLOWED_SKIPS.filter((x) => x.requires.kind === 'path')) {
        const platform = e.needs?.platform ?? process.platform;
        said.length = 0;
        expect(describeAllowedSkip(e.id, root, platform, false), `${e.id}: empty root must skip`).not.toBe(describe);
        expect(said[0], `${e.id}: the skip is announced with its reason and what is missing`).toContain(e.reason);
        expect(said[0]).toContain(`dependency absent: ${e.requires.name}`);
        for (const rel of [e.requires.name, ...(e.needs?.paths ?? [])]) fs.mkdirSync(path.join(root, rel), { recursive: true });
        said.length = 0;
        expect(describeAllowedSkip(e.id, root, platform, false), `${e.id}: everything present must RUN`).toBe(describe);
        expect(said, `${e.id}: running announces nothing`).toEqual([]);
        if (e.needs?.paths?.length) { // dependency present but the extra path missing: skip, and say the DEPENDENCY IS PRESENT, never "absent"
          fs.rmSync(path.join(root, e.needs.paths[0]), { recursive: true, force: true }); said.length = 0;
          expect(describeAllowedSkip(e.id, root, platform, false), `${e.id}: a missing extra path must skip`).not.toBe(describe);
          expect(said[0]).toContain(e.needs.paths[0]); expect(said[0]).not.toContain('dependency absent');
        }
        if (e.needs?.platform) { // right files present, wrong platform: skip, naming the platform
          for (const rel of e.needs.paths ?? []) fs.mkdirSync(path.join(root, rel), { recursive: true });
          said.length = 0;
          expect(describeAllowedSkip(e.id, root, e.needs.platform === 'linux' ? 'darwin' : 'linux', false), `${e.id}: wrong platform must skip`).not.toBe(describe);
          expect(said[0]).toContain(`needs platform ${e.needs.platform}`); expect(said[0]).not.toContain('dependency absent');
        }
      }
      for (const e of ALLOWED_SKIPS.filter((x) => x.requires.kind === 'env')) {
        const old = process.env[e.requires.name];
        const oldPath = process.env.PATH;
        // An entry may accept an alternative way to satisfy it (arduinoBuildRuns takes the variable OR an arduino-cli on
        // PATH). "Unset must skip" is therefore only true when the alternatives are absent too, so the case builds that
        // machine instead of assuming it: the environment is what these entries read, and a machine that has the tool is
        // exactly the machine a person would install it on.
        const alternativePath = e.alsoAccepted?.some((r) => r.kind === 'onPath');
        const emptyBin = alternativePath ? fs.mkdtempSync(path.join(os.tmpdir(), 'allow-path-')) : null;
        try {
          delete process.env[e.requires.name];
          if (emptyBin) process.env.PATH = emptyBin;
          expect(describeAllowedSkip(e.id), `${e.id}: unset, with every alternative absent, must skip`).not.toBe(describe);
          if (emptyBin) {
            // the variable alone still runs it, which is the explicit way
            process.env.PATH = oldPath;
            process.env[e.requires.name] = '/somewhere';
            expect(describeAllowedSkip(e.id), `${e.id}: set must RUN`).toBe(describe);
            // and the alternative alone runs it too: a toolchain a person installed, with no variable in sight
            delete process.env[e.requires.name];
            const withTool = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-tool-'));
            const tool = path.join(withTool, e.alsoAccepted!.find((r) => r.kind === 'onPath')!.name);
            fs.writeFileSync(tool, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
            process.env.PATH = withTool;
            expect(describeAllowedSkip(e.id), `${e.id}: the alternative alone must RUN`).toBe(describe);
            fs.rmSync(withTool, { recursive: true, force: true });
          } else {
            process.env[e.requires.name] = '/somewhere';
            expect(describeAllowedSkip(e.id), `${e.id}: set must RUN`).toBe(describe);
          }
        } finally {
          if (old === undefined) delete process.env[e.requires.name]; else process.env[e.requires.name] = old;
          if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
          if (emptyBin) fs.rmSync(emptyBin, { recursive: true, force: true });
        }
      }
      // The branch above only exists when the entry declares its alternative, so the declaration itself is asserted:
      // dropping `alsoAccepted` from the entry must fail here, not quietly shrink the test to the variable-only case.
      const arduino = ALLOWED_SKIPS.find((x) => x.id === 'arduinoBuildRuns');
      expect(arduino?.alsoAccepted?.map((r) => `${r.kind}:${r.name}`), 'arduinoBuildRuns accepts arduino-cli on PATH as well as the variable').toEqual(['onPath:arduino-cli']);
      const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-bare-'));
      const oldPath = process.env.PATH; const oldVar = process.env.STUDIO_TOOL_ARDUINO_CLI;
      said.length = 0;
      try {
        delete process.env.STUDIO_TOOL_ARDUINO_CLI; process.env.PATH = bare;
        expect(describeAllowedSkip('arduinoBuildRuns'), 'neither way present must skip').not.toBe(describe);
        // and the unmet reason names BOTH ways, so a person with the toolchain installed but no variable is told they are fine
        expect(said[0]).toContain('STUDIO_TOOL_ARDUINO_CLI'); expect(said[0]).toContain('arduino-cli on PATH');
      } finally {
        if (oldVar === undefined) delete process.env.STUDIO_TOOL_ARDUINO_CLI; else process.env.STUDIO_TOOL_ARDUINO_CLI = oldVar;
        if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
        fs.rmSync(bare, { recursive: true, force: true });
      }
    } finally { console.warn = warn; fs.rmSync(root, { recursive: true, force: true }); }
  });
  // The product's resolver (server/tools.mjs isExecutable) requires a regular file and X_OK; X_OK alone is true for a
  // searchable directory, so this case is the one that would have gone on passing while the guard said "installed" about
  // a directory and the resolver said no.
  it("a directory named like the tool on PATH does not count as installed: the guard uses the resolver's rule", () => {
    const oldPath = process.env.PATH; const oldVar = process.env.STUDIO_TOOL_ARDUINO_CLI;
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-dir-'));
    const warn = console.warn; const said: string[] = []; console.warn = (m: string) => { said.push(String(m)); };
    try {
      delete process.env.STUDIO_TOOL_ARDUINO_CLI;
      fs.mkdirSync(path.join(bin, 'arduino-cli'), { recursive: true }); // searchable, and not a program
      process.env.PATH = bin;
      said.length = 0;
      expect(describeAllowedSkip('arduinoBuildRuns'), 'a directory is not an executable').not.toBe(describe);
      expect(said[0], 'and the skip still names the tool on PATH as one of the ways').toContain('arduino-cli on PATH');
      fs.rmSync(path.join(bin, 'arduino-cli'), { recursive: true, force: true });
      fs.writeFileSync(path.join(bin, 'arduino-cli'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      said.length = 0;
      expect(describeAllowedSkip('arduinoBuildRuns'), 'the same path as a regular executable file is installed').toBe(describe);
      expect(said, 'running announces nothing').toEqual([]);
    } finally {
      console.warn = warn;
      if (oldVar === undefined) delete process.env.STUDIO_TOOL_ARDUINO_CLI; else process.env.STUDIO_TOOL_ARDUINO_CLI = oldVar;
      if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });
  // The guard and the app must answer one question the same way: where is arduino-cli? This case asks the product's own
  // resolver (server/tools.mjs resolveTool) and the guard about the same six machines and requires one answer from both.
  // Two of the six are the ones that used to disagree: a saved override, and a bundled copy under vendor/tools.
  it('the guard and the product resolver agree, on every way the tool can be found', async () => {
    const { pathToFileURL } = await import('node:url');
    const mod = (await import(pathToFileURL(path.join(process.cwd(), 'server', 'tools.mjs')).href)) as any;
    // The product's own entry, so a rename of the exe or the id cannot leave this case testing a tool nobody resolves.
    const tool = mod.TOOLS.find((t: any) => t.id === 'arduino-cli');
    expect(tool, "the product's tool list names arduino-cli").toBeTruthy();
    const oldPath = process.env.PATH; const oldVar = process.env.STUDIO_TOOL_ARDUINO_CLI;
    const warn = console.warn; console.warn = () => {};
    const made: string[] = [];
    const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); made.push(d); return d; };
    const exe = (dir: string) => { const f = path.join(dir, 'arduino-cli'); fs.writeFileSync(f, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); return f; };
    type Fixture = { label: string; setup: () => string };
    const fixture = (label: string, setup: (root: string, pathDir: string) => void): Fixture => ({
      label,
      setup: () => { const root = tmp('parity-root-'); const pathDir = tmp('parity-bin-'); setup(root, pathDir); process.env.PATH = pathDir; return root; },
    });
    const fixtures: Fixture[] = [
      fixture('nothing anywhere', () => {}),
      fixture('a regular executable file on PATH', (_root, pathDir) => { exe(pathDir); }),
      fixture('a directory named arduino-cli on PATH', (_root, pathDir) => { fs.mkdirSync(path.join(pathDir, 'arduino-cli'), { recursive: true }); }),
      fixture('a saved override pointing at a file', (root) => {
        const p = exe(tmp('parity-override-'));
        fs.writeFileSync(path.join(root, 'tools.local.json'), JSON.stringify({ 'arduino-cli': p }));
      }),
      fixture('a saved override pointing at a directory', (root) => {
        const d = tmp('parity-override-dir-'); fs.mkdirSync(path.join(d, 'arduino-cli'), { recursive: true });
        fs.writeFileSync(path.join(root, 'tools.local.json'), JSON.stringify({ 'arduino-cli': path.join(d, 'arduino-cli') }));
      }),
      fixture('a bundled copy under vendor/tools', (root) => {
        const d = path.join(root, 'vendor', 'tools', 'arduino-cli', 'bin'); fs.mkdirSync(d, { recursive: true }); exe(d);
      }),
      // The rule in the commit: a saved override that no longer works is not a fallback. Without this fixture the two
      // readings look the same, because the override fixtures above have an empty PATH - a resolver that fell back to PATH
      // and one that refused would both answer absent. Here the tool is on PATH and the override is broken, so a fallback
      // would answer installed and the refusal answers absent. Mutating the resolver to fall back turns this case red.
      fixture('a broken override with a working tool on PATH', (root, pathDir) => {
        exe(pathDir);
        fs.writeFileSync(path.join(root, 'tools.local.json'), JSON.stringify({ 'arduino-cli': path.join(root, 'gone', 'arduino-cli') }));
      }),
    ];
    try {
      delete process.env.STUDIO_TOOL_ARDUINO_CLI; // the explicit variable is covered by its own entry, not by this case
      for (const f of fixtures) {
        const root = f.setup();
        const app = mod.resolveTool(root, tool);
        expect(describeAllowedSkip('arduinoBuildRuns', root) === describe, `${f.label}: guard says ${app.path ? 'installed' : 'absent'}, resolver says ${JSON.stringify(app)}`).toBe(app.path !== null);
      }
    } finally {
      console.warn = warn;
      if (oldVar === undefined) delete process.env.STUDIO_TOOL_ARDUINO_CLI; else process.env.STUDIO_TOOL_ARDUINO_CLI = oldVar;
      if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
      for (const d of made) fs.rmSync(d, { recursive: true, force: true });
    }
  });
  it('the only use of describeAllowedSkip in a test file is the exact form describeAllowedSkip(\'<id>\')( : no flag, no alias, no variable', () => {
    for (const f of testFiles()) {
      if (f === 'engineRequired.test.ts') continue;
      expect(allowedSkipUseProblems(read(f)), `${f}`).toEqual([]);
    }
  });
  it('MUTANTS: every other way to call it is refused (a flag, a variable, an alias, a spread, a property, a template id)', () => {
    const bad = [
      "describeAllowedSkip('electronFuses', false)('x', () => {});",
      "const d = describeAllowedSkip('electronFuses', false); d('x', () => {});",
      "const d = describeAllowedSkip('electronFuses'); d('x', () => {});",
      "const g = describeAllowedSkip; g('electronFuses')('x', () => {});",
      "describeAllowedSkip(...['electronFuses', false])('x', () => {});",
      "helpers.describeAllowedSkip('electronFuses')('x', () => {});",
      "describeAllowedSkip(`electronFuses`)('x', () => {});",
      "describeAllowedSkip(id)('x', () => {});",
    ];
    for (const src of bad) expect(allowedSkipUseProblems(`import { describeAllowedSkip } from './helpers/engineRequired';\n${src}`), src).not.toEqual([]);
    // import forms: an alias or any other binding is refused, whatever else is imported with it
    for (const imp of ["import { describeAllowedSkip as d } from './helpers/engineRequired';", "import { describeAllowedSkip as d, describe } from './helpers/engineRequired';", "import * as h from './helpers/engineRequired'; const d = h.describeAllowedSkip;",
      "import { describe as describeAllowedSkip } from 'vitest';", "import describeAllowedSkip from './helpers/engineRequired';", "import { itEngine, describeAllowedSkip as skipper } from './helpers/engineRequired';"]) {
      expect(allowedSkipUseProblems(`${imp}\ndescribeAllowedSkip('electronFuses')('x', () => {});`), imp).not.toEqual([]);
    }
    // a // inside a string or a regex literal must not hide the rest of the line
    for (const src of ["const q = '//'; const d = describeAllowedSkip('electronFuses', false); d('x', () => {});", "const q = \"//\"; const d = describeAllowedSkip('electronFuses'); d('x', () => {});",
      "const q = `//`; describeAllowedSkip('electronFuses', false)('x', () => {});", "const re = /a\\//; const d = describeAllowedSkip('electronFuses', false); d('x', () => {});"]) {
      expect(allowedSkipUseProblems(`import { describeAllowedSkip } from './helpers/engineRequired';\n${src}`), src).not.toEqual([]);
    }
    expect(allowedSkipUseProblems("import {\n  describeAllowedSkip,\n} from './helpers/engineRequired';\n// describeAllowedSkip('x', false) is discussed here\ndescribeAllowedSkip('electronFuses')('x', () => {});")).toEqual([]);
  });
  it('a half-installed gate machine FAILS, it does not skip: dependency present, platform right, a needed path missing, under REQUIRED', () => {
    const e = ALLOWED_SKIPS.find((x) => x.id === 'electronFuses')!;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'half-'));
    try {
      fs.mkdirSync(path.join(root, e.requires.name), { recursive: true });
      const v = allowedSkipVerdict(e, root, 'linux', true);
      expect(v.kind).toBe('fail'); expect(v.message).toContain('is installed but'); expect(v.message).toContain('desktop/node_modules/electron/dist/electron'); expect(v.message).toMatch(/run the desktop install with scripts/);
      expect(allowedSkipVerdict(e, root, 'linux', false).kind, 'a developer machine, not under the gate: a loud skip').toBe('skip');
      expect(allowedSkipVerdict(e, root, 'darwin', true).kind, 'wrong platform stays a loud skip').toBe('skip');
      expect(allowedSkipVerdict(e, fs.mkdtempSync(path.join(os.tmpdir(), 'none-')), 'linux', true).kind, 'absent dependency stays a loud skip').toBe('skip');
      fs.mkdirSync(path.join(root, 'desktop/node_modules/electron/dist'), { recursive: true }); fs.writeFileSync(path.join(root, 'desktop/node_modules/electron/dist/electron'), '');
      expect(allowedSkipVerdict(e, root, 'linux', true).kind, 'everything present: run').toBe('run');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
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
});

describe('the helper is the only way a test file skips: every raw skip form is refused', () => {
  const bad = (src: string, name = 'newEngine.test.ts') => rawSkipProblems(name, `// reads process.env.ESP32SIM_DIR\n${src}`);
  it('refuses describe/it/test .skip, .skipIf, .runIf and .todo, chained or not', () => {
    for (const code of ["describe.skip('x', () => {});", "it.skip('x', () => {});", "test.skip('x', () => {});", "describe.skipIf(!ok)('x', () => {});", "it.skipIf(!ok)('x', () => {});",
      "describe.runIf(ok)('x', () => {});", "it.todo('x');", "it.concurrent.skip('x', () => {});", "const d = ok ? describe : describe.skip;", "xit('x', () => {});", "xdescribe('x', () => {});"]) {
      expect(bad(code).length, code).toBeGreaterThan(0);
    }
  });
  it('refuses a runtime skip from inside a test (ctx.skip, context.skip, t.skip)', () => {
    expect(bad("it('x', (ctx) => { if (!fs.existsSync(f)) ctx.skip(); });").join('\n')).toMatch(/ctx\.skip|\.skip\(/);
    expect(bad("it('x', async (context) => { context.skip(); });").length).toBeGreaterThan(0);
  });
  it('refuses an early return on a missing engine file or flag inside a test, which passes without testing anything', () => {
    for (const code of ["it('x', () => {\n  if (!fs.existsSync(path.join(D, 'web/wasm/esp32sim.wasm'))) return;\n  expect(1).toBe(1);\n});",
      "it('x', () => {\n  if (!ok) return;\n});", "it('x', async () => {\n  if (!D) { return; }\n});", "it('x', () => {\n  if (!have) return undefined;\n});"]) {
      expect(bad(code).length, code).toBeGreaterThan(0);
    }
  });
  it('SECURITY INPUTS, each must be red: a neutral name, warn-then-return, === false, === undefined, bracket access, destructure, .only', () => {
    for (const code of [
      "it('x', () => {\n  if (!fs.existsSync(f)) return;\n});", "it('x', () => { if (!thing) { console.warn('no'); return; } });",
      "it('x', () => {\n  if (have === false) return;\n});", "it('x', () => {\n  if (D === undefined) return;\n});",
      "describe['skip']('x', () => {});", "it['skipIf'](!ok)('x', () => {});", "const { skip } = describe; skip('x', () => {});", "const { skipIf } = it;",
      'describe.' + 'only(\'x\', () => {});', 'it.' + 'only(\'x\', () => {});', "it . skip('x', () => {});", "describe\n  .skip('x', () => {});",
    ]) expect(bad(code).length, code).toBeGreaterThan(0);
  });
  it('the early-return pragma needs a stated reason and exists once', () => {
    expect(bad("it('x', () => {\n  if (!ok) return; // early-return-ok:\n});").length).toBeGreaterThan(0);
    expect(bad("it('x', () => {\n  if (!ok) return; // early-return-ok: cannot be built on this OS\n});")).toEqual([]);
    const using = testFiles().filter((f) => EARLY_RETURN_PRAGMA.test(read(f)) && f !== 'engineRequired.test.ts');
    expect(using, 'adding an early-return-ok is a deliberate edit of this line').toEqual(['esp32simIpc.test.ts']);
  });
  it('MUTANT files the reviewer ran: ctx.skip, an early return, and a file that imports the helper but still calls describe.skip', () => {
    expect(bad("import { it } from 'vitest';\nit('boots', (ctx) => { if (!process.env.ESP32SIM_DIR) ctx.skip(); });\n")).not.toEqual([]);
    expect(bad("import { it } from 'vitest';\nit('boots', () => {\n  if (!process.env.ESP32SIM_DIR) return;\n});\n")).not.toEqual([]);
    expect(bad("import { describe } from 'vitest';\nimport { describeEngine } from './helpers/engineRequired';\nconst d = describeEngine('x', true, 'y', 'z');\nconst e = describe.skip;\ne('x', () => {});\n")).not.toEqual([]);
  });
  it('leaves ordinary code alone: a field called skip, text in a string, and the helper through its own API', () => {
    expect(bad("const o = { skip: ['jit'] }; if (!over.skip?.includes('wasm')) f(); expect(TOUR.skip).toBe('Skip');")).toEqual([]);
    expect(bad("const d = describeEngine('x', ok, 'y', 'z'); d('s', () => {}); const t = itEngine('x', ok, 'y', 'z'); t('s', () => {});")).toEqual([]);
    expect(rawSkipProblems('plain.test.ts', "it('x', () => { if (!list.length) return; expect(list).toBeTruthy(); });")).toEqual([]); // a file that never reads the engine is out of scope
  });
  it('the helper itself is the one file allowed to spell them; the guard test is the other, for its samples', () => {
    expect(rawSkipProblems('helpers/engineRequired.ts', 'return describe.skip;')).toEqual([]);
    expect(rawSkipProblems('engineRequired.test.ts', "describe.skip('x')")).toEqual([]);
    expect(rawSkipProblems('helpers/other.ts', 'return describe.skip;').length).toBeGreaterThan(0);
  });
  it('no test file or test helper in the repo uses a raw skip form', () => {
    const files = [...testFiles(), ...fs.readdirSync(path.join(TESTS, 'helpers')).map((f) => `helpers/${f}`)];
    const found: string[] = [];
    for (const f of files) found.push(...rawSkipProblems(f, fs.readFileSync(path.join(TESTS, f), 'utf8')).map((m) => `${f}: ${m}`));
    expect(found, 'skip only through describeEngine()/itEngine()/describeAllowedSkip() in src/__tests__/helpers/engineRequired.ts').toEqual([]);
  });
  it('the scan covers every test file under src, not only src/__tests__', () => {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
    const outside = walk(path.join(ROOT, 'src')).filter((f) => /\.test\.tsx?$/.test(f) && !f.startsWith(TESTS));
    for (const f of outside) expect(rawSkipProblems(path.relative(ROOT, f), fs.readFileSync(f, 'utf8')), f).toEqual([]);
  });
});
