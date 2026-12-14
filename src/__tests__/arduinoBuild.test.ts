// @vitest-environment node
// Stub-based tests for server/arduinoBuild.mjs. No real arduino-cli is needed or used: a stub CLI in a temp dir stands
// in, printing the shapes the real 1.6.0 CLI printed when I ran it (version line, core list JSON, board listall JSON,
// gcc-style diagnostics, ANSI colours, "Error during build: exit status 1"). The real end-to-end build was measured
// separately with the actual toolchain; these tests are what keep the parsing and the guards honest.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { arduinoBoards, arduinoInfo, parseDiagnostics, runArduinoBuild, stripAnsi } from '../../server/arduinoBuild.mjs';

// The stub gets its log and mode paths baked in: the runner hands the child a minimal environment on purpose, so
// anything the stub needs must be in the script itself rather than in env vars we would have to leak through.
const stubSource = (logPath: string, modePath: string): string => `#!/bin/sh
echo "$*" >> "${logPath}"
if [ "$1" = "version" ]; then echo "arduino-cli  Version: 9.9.9-stub Commit: abc Date: 2026-01-01T00:00:00Z"; exit 0; fi
if [ "$1" = "core" ]; then
  cat <<'JSON'
{"platforms":[{"id":"arduino:avr","installed_version":"1.8.8","name":"Arduino AVR Boards"}]}
JSON
  exit 0
fi
if [ "$1" = "board" ]; then
  cat <<'JSON'
{"boards":[{"name":"Arduino UNO","fqbn":"arduino:avr:uno"},{"name":"Arduino Nano","fqbn":"arduino:avr:nano"},{"name":"bad fqbn","fqbn":"not a fqbn"}]}
JSON
  exit 0
fi
if [ "$1" = "compile" ]; then
  out=""
  sketch=""
  prev=""
  for a in "$@"; do
    if [ "$prev" = "--output-dir" ]; then out="$a"; fi
    prev="$a"
    sketch="$a"
  done
  mode=ok
  if [ -f "${modePath}" ]; then mode=$(cat "${modePath}"); fi
  case "$mode" in
    ok)
      echo "Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes."
      printf ':100000000C9434000C943E000C943E000C943E00B4\\n:00000001FF\\n' > "$out/Blink.ino.hex"
      exit 0 ;;
    fail)
      printf '\\033[92mUsed platform\\033[0m\\n'
      printf '%s: In function setup:\\n' "$sketch/Blink.ino"
      printf '%s:1:32: \\033[91merror:\\033[0m expected ; before } token\\n' "$sketch/Blink.ino"
      echo "Error during build: exit status 1"
      exit 1 ;;
  esac
fi
exit 0
`;

let tmp: string, root: string, projects: string, cli: string, log: string, mode: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arduinotest-'));
  root = path.join(tmp, 'root');
  projects = path.join(root, 'Projects');
  fs.mkdirSync(projects, { recursive: true });
  cli = path.join(tmp, 'arduino-cli');
  log = path.join(tmp, 'calls.log');
  mode = path.join(tmp, 'mode');
  fs.writeFileSync(cli, stubSource(log, mode), { mode: 0o755 });
  fs.writeFileSync(log, '');
  process.env.STUDIO_TOOL_ARDUINO_CLI = cli;
});

afterEach(() => {
  delete process.env.STUDIO_TOOL_ARDUINO_CLI;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const calls = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
const blink = { fqbn: 'arduino:avr:uno', sketchName: 'Blink.ino', sketchText: 'void setup(){}\nvoid loop(){}\n' };
const build = (req = {}, opts = {}) => runArduinoBuild(root, projects, { ...blink, ...req }, opts);

/**
 * Runs `fn` with no arduino-cli anywhere the resolver can look: the override unset and PATH pointing at an empty
 * directory. The two cases below exist to check what the product does when the tool is missing, so they control the
 * environment instead of assuming it - unsetting the override alone was only correct while no arduino-cli was on PATH,
 * and the gate image now installs one. Do not put this back to an env-var-only simulation: that version passed only
 * because the machine was bare, and it goes red the moment the toolchain the product talks to is really installed.
 */
const withNoArduinoCli = async <T>(fn: () => Promise<T>): Promise<T> => {
  const savedPath = process.env.PATH;
  const savedOverride = process.env.STUDIO_TOOL_ARDUINO_CLI;
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'no-cli-'));
  delete process.env.STUDIO_TOOL_ARDUINO_CLI;
  process.env.PATH = empty;
  try {
    return await fn();
  } finally {
    if (savedPath === undefined) delete process.env.PATH; else process.env.PATH = savedPath;
    if (savedOverride !== undefined) process.env.STUDIO_TOOL_ARDUINO_CLI = savedOverride;
    fs.rmSync(empty, { recursive: true, force: true });
  }
};

describe('arduinoInfo', () => {
  it('reports the version and the installed cores', async () => {
    const info = await arduinoInfo(root);
    expect(info.found).toBe(true);
    if (!info.found) throw new Error('expected the toolchain to be found');
    expect(info.version).toContain('9.9.9-stub');
    expect(info.cores).toEqual([{ id: 'arduino:avr', version: '1.8.8', name: 'Arduino AVR Boards' }]);
    expect(info.message).toBeNull();
  });

  it('is a state, not an error, when arduino-cli is not installed', async () => {
    const info = await withNoArduinoCli(() => arduinoInfo(root));
    expect(info.found).toBe(false);
    if (info.found) throw new Error('expected the toolchain to be missing');
    expect(info.install.tool).toBe('arduino-cli');
    // the message names what to install and how, so the dialog never looks like a bug
    expect(info.message).toContain('arduino-cli was not found');
    expect(info.message).toContain('core install');
  });
});

describe('arduinoBoards', () => {
  it('reads the boards the installed cores can build for and drops malformed FQBNs', async () => {
    const { boards } = await arduinoBoards(root);
    expect(boards.map((b: { fqbn: string }) => b.fqbn)).toEqual(['arduino:avr:uno', 'arduino:avr:nano']);
  });
});

describe('runArduinoBuild', () => {
  it('compiles a sketch and hands back the hex the toolchain produced', async () => {
    const r = await build();
    expect(r.ok).toBe(true);
    const hex = r.hex!;
    expect(hex.fileName).toBe('Blink.ino.hex');
    expect(hex.size).toBeGreaterThan(0);
    expect(hex.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Buffer.from(hex.bytesBase64, 'base64').length).toBe(hex.size);
    expect(r.sizeLine).toContain('Sketch uses 924 bytes');
    // the compile was one invocation with an args array, not a shell string
    const compileCall = calls().find((c) => c.startsWith('compile'));
    expect(compileCall).toContain('--fqbn arduino:avr:uno');
    expect(compileCall).toContain('--output-dir');
  });

  it('never writes into the folder the sketch came from', async () => {
    const src = path.join(tmp, 'MyBlink');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, 'MyBlink.ino'), 'void setup(){}\nvoid loop(){}\n');
    const before = fs.readdirSync(src).sort();
    const r = await runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchPath: src }, {});
    expect(r.ok).toBe(true);
    expect(fs.readdirSync(src).sort()).toEqual(before);
    // the build folder we made is gone again
    expect(fs.readdirSync(root).filter((f) => f.startsWith('arduino-build-'))).toEqual([]);
  });

  it('refuses a sketch file whose derived folder name would leave the temp root, by shape', async () => {
    // "...ino" strips to '..', ".ino" to '', "..ino" to '.' - each would put the copy outside the temp root.
    for (const f of ['...ino', '.ino', '..ino']) {
      const src = path.join(tmp, `bad${f.replace(/[^A-Za-z0-9]/g, 'x')}`);
      fs.mkdirSync(src);
      fs.writeFileSync(path.join(src, f), 'void setup(){}\nvoid loop(){}\n');
      await expect(runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchPath: src }, {})).rejects.toMatchObject({ code: 'bad-sketch' });
      // nothing was copied out: no .ino anywhere beside the temp root, and no build folder left behind
      expect(fs.readdirSync(tmp).filter((n) => n.endsWith('.ino'))).toEqual([]);
      expect(fs.readdirSync(root).filter((n) => n.startsWith('arduino-build-'))).toEqual([]);
    }
  });

  it('accepts a 64-character sketch name and refuses 65', async () => {
    const okName = 'a'.repeat(64);
    const src = path.join(tmp, 'len-ok');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, `${okName}.ino`), 'void setup(){}\nvoid loop(){}\n');
    const r = await runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchPath: src }, {});
    expect(r.ok).toBe(true);

    const tooLong = 'b'.repeat(65);
    const src2 = path.join(tmp, 'len-bad');
    fs.mkdirSync(src2);
    fs.writeFileSync(path.join(src2, `${tooLong}.ino`), 'void setup(){}\nvoid loop(){}\n');
    await expect(runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchPath: src2 }, {})).rejects.toMatchObject({ code: 'bad-sketch' });
  });

  it('applies the sketch size cap to a folder, not only to pasted text', async () => {
    const src = path.join(tmp, 'BigSketch');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, 'BigSketch.ino'), 'void setup(){}\nvoid loop(){}\n');
    fs.writeFileSync(path.join(src, 'blob.h'), Buffer.alloc(600 * 1024, 0x41));
    await expect(runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchPath: src }, {})).rejects.toMatchObject({ code: 'bad-sketch' });
  });

  it('reports a broken link in the sketch folder as bad-sketch, not a raw filesystem error', async () => {
    const src = path.join(tmp, 'Linky');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, 'Linky.ino'), 'void setup(){}\nvoid loop(){}\n');
    fs.symlinkSync(path.join(tmp, 'does-not-exist.h'), path.join(src, 'dangling.h'));
    await expect(runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchPath: src }, {})).rejects.toMatchObject({ code: 'bad-sketch' });
  });

  it('returns the compiler own errors, with the user file name and line, when the sketch does not compile', async () => {
    fs.writeFileSync(mode, 'fail');
    const r = await build();
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('build-failed');
    expect(r.diagnostics).toEqual([
      { file: 'Blink.ino', line: 1, column: 32, severity: 'error', message: 'expected ; before } token' },
    ]);
    // ANSI colour from the real CLI is stripped out of the log we hand on
    expect(r.log).not.toContain('\u001b[');
    expect(r.log).toContain('Error during build: exit status 1');
  });

  it('refuses a board no installed core builds for, without running a compile', async () => {
    await expect(build({ fqbn: 'arduino:avr:nope' })).rejects.toMatchObject({ code: 'unknown-board' });
    expect(calls().some((c) => c.startsWith('compile'))).toBe(false);
  });

  it('refuses a board string that is not an FQBN at all', async () => {
    await expect(build({ fqbn: 'arduino:avr:uno --output-dir /tmp/x' })).rejects.toMatchObject({ code: 'bad-board' });
    expect(calls().some((c) => c.startsWith('compile'))).toBe(false);
  });

  it('refuses an empty sketch and a sketch name that is not a name', async () => {
    await expect(build({ sketchText: '   ' })).rejects.toMatchObject({ code: 'bad-sketch' });
    await expect(build({ sketchName: '../../evil.ino' })).rejects.toMatchObject({ code: 'bad-sketch' });
  });

  it('does not let sketch text run as shell', async () => {
    const marker = path.join(tmp, 'pwned');
    const r = await build({ sketchText: `void setup(){}\nvoid loop(){}\n// $(touch ${marker})\n` });
    expect(r.ok).toBe(true);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('says the toolchain is missing instead of failing generically', async () => {
    await expect(withNoArduinoCli(() => build())).rejects.toMatchObject({ code: 'toolchain-missing' });
  });
});

describe('output handling', () => {
  it('strips ANSI colour and reads gcc diagnostics from the shapes the real CLI prints', () => {
    const real = [
      '\u001b[92mUsed platform\u001b[0m \u001b[92mVersion\u001b[0m',
      "/home/u/Blink/Blink.ino: In function 'void setup()':",
      "/home/u/Blink/Blink.ino:1:36: error: expected ';' before '}' token",
      ' void setup() { pinMode(13, OUTPUT) }',
      '                                    ^',
      "/home/u/Blink/Blink.ino:2:3: warning: unused variable 'x'",
    ].join('\n');
    expect(stripAnsi(real)).not.toContain('\u001b[');
    expect(parseDiagnostics(real)).toEqual([
      { file: '/home/u/Blink/Blink.ino', line: 1, column: 36, severity: 'error', message: "expected ';' before '}' token" },
      { file: '/home/u/Blink/Blink.ino', line: 2, column: 3, severity: 'warning', message: "unused variable 'x'" },
    ]);
  });
});
