// Build an Arduino sketch (.ino) with the user's OWN, already installed arduino-cli.
// Written from the public arduino-cli docs (compile, core list, board listall) only.
//
// Rules this file enforces:
//  - No downloads, installs or network calls. It never runs `core install`, `lib install` or `update-index`:
//    the cores the user already has are the cores that build. A missing core is reported, not fetched.
//  - Only an allowlist of arduino-cli invocations, spawned with an args array, never a shell string:
//    `version`, `core list --format json`, `board listall --format json`, `compile --fqbn ... --output-dir ...`.
//  - The FQBN is checked against the boards the installed cores actually report, so a typo cannot reach the CLI
//    as a stray argument.
//  - The sketch is COPIED into a temp build folder under the data dir and built there. arduino-cli writes build
//    artifacts next to what it builds, and the user's own folder is never written to.
//  - The child gets a minimal environment, not a copy of ours. Wall-clock timeout, output byte cap, and the
//    whole process tree killed on timeout or cancel.
//
// Honest limits (read before relying on this):
//  - Compiling runs the sketch's own code through the preprocessor and includes: a build executes the sketch
//    author's code with the user's rights. Only build sketches you trust. The cleaned env limits what leaks;
//    it is not a sandbox.
//  - arduino-cli resolves the core's own recipes, so what the compiler does inside a core is that core's business.
//  - The version shown is whatever `arduino-cli version` prints; it is not pinned against a known-good release.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { baseEnv, runLimited } from './idfBuild.mjs';
import { TOOLS, resolveTool } from './tools.mjs';

export class ArduinoError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const DEFAULTS = {
  infoTimeoutMs: 15_000,
  buildTimeoutMs: 180_000,
  maxOutputBytes: 256 * 1024,
  maxSketchBytes: 512 * 1024,
};

/** Where to get the toolchain. One place, so the UI and the error text cannot drift apart. */
export const INSTALL_HINT = {
  tool: 'arduino-cli',
  url: 'https://arduino.github.io/arduino-cli/latest/installation/',
  steps: [
    'Install arduino-cli from arduino.github.io/arduino-cli (one binary, no IDE needed).',
    'Install a core for your board, for example: arduino-cli core install arduino:avr',
    'Set the path in Settings → Toolchain if it is not on PATH, then press Re-detect there.',
  ],
};

const arduinoTool = () => {
  const t = TOOLS.find((x) => x.id === 'arduino-cli');
  if (!t) throw new ArduinoError('toolchain-missing', 'arduino-cli is not in the tool list.');
  return t;
};

/** The resolved arduino-cli, or an error that says how to get one. Never guesses a path. */
export function resolveArduino(root) {
  const t = arduinoTool();
  const r = resolveTool(root, t);
  if (!r?.path) {
    throw new ArduinoError(
      'toolchain-missing',
      `arduino-cli was not found, so nothing can be compiled. ${INSTALL_HINT.steps[0]} ${INSTALL_HINT.steps[1]} ${INSTALL_HINT.steps[2]}`,
    );
  }
  return { path: r.path, source: r.source };
}

/** Compiler output carries ANSI colours; strip them so the panel and the log are readable text. */
export const stripAnsi = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

const DIAG_RE = /^(.*?):(\d+):(?:(\d+):)?\s*(error|warning|note|fatal error):\s*(.*)$/;

/**
 * The toolchain's own diagnostics, as rows. This is the compiler's sentence, not ours: the UI shows these
 * verbatim so a person can act on the same words they would see in a terminal.
 */
export function parseDiagnostics(text) {
  const out = [];
  for (const raw of stripAnsi(text).split('\n')) {
    const m = DIAG_RE.exec(raw.trim());
    if (!m) continue;
    out.push({
      file: m[1],
      line: Number(m[2]),
      column: m[3] ? Number(m[3]) : null,
      severity: m[4] === 'fatal error' ? 'error' : m[4],
      message: m[5].trim(),
    });
  }
  return out;
}

const run = async (bin, args, opts) => {
  try {
    return await runLimited(bin, args, { env: baseEnv(process.env), maxBytes: DEFAULTS.maxOutputBytes, ...opts });
  } catch (e) {
    throw new ArduinoError('toolchain-failed', `Could not run ${path.basename(bin)}: ${e?.message ?? e}`);
  }
};

/**
 * What the installed toolchain is and what it can build. found:false carries the install hint instead of an
 * exception, because "not installed yet" is a state the dialog shows, not an error it reports.
 */
export async function arduinoInfo(root, options = {}) {
  let bin;
  try {
    bin = resolveArduino(root);
  } catch (e) {
    if (e instanceof ArduinoError && e.code === 'toolchain-missing') {
      return { found: false, install: INSTALL_HINT, message: e.message };
    }
    throw e;
  }
  const timeoutMs = options.infoTimeoutMs ?? DEFAULTS.infoTimeoutMs;
  const v = await run(bin.path, ['version'], { timeoutMs });
  const version = stripAnsi(v.output).split('\n').map((l) => l.trim()).filter(Boolean).find((l) => /version/i.test(l)) ?? '';
  const cl = await run(bin.path, ['core', 'list', '--format', 'json'], { timeoutMs });
  let cores = [];
  if (cl.code === 0) {
    try {
      const parsed = JSON.parse(cl.output);
      cores = (parsed.platforms ?? []).map((p) => ({
        id: p.id,
        version: p.installed_version ?? p.installed ?? '',
        name: p.name ?? p.id,
      }));
    } catch {
      /* a core list we cannot read is reported as no cores, not as a crash */
    }
  }
  return {
    found: true,
    path: bin.path,
    source: bin.source,
    // Just the number: the raw line is "Version: 1.6.0 Commit: ... Date: ...", which is noise in a header.
    version: (/Version:\s*(\S+)/.exec(version)?.[1] ?? version.replace(/^arduino-cli\s*/i, '')),
    cores,
    // A toolchain with no core installed cannot build anything: the dialog says so before the user picks a board.
    message: cores.length ? null : 'arduino-cli is installed, but no core is. Install one, for example: arduino-cli core install arduino:avr',
  };
}

const FQBN_RE = /^[A-Za-z0-9_.-]{1,40}:[A-Za-z0-9_.-]{1,40}(?::[A-Za-z0-9_.-]{1,60})?$/;

/** The boards the installed cores can build for, straight from the toolchain. */
export async function arduinoBoards(root, options = {}) {
  const bin = resolveArduino(root);
  const r = await run(bin.path, ['board', 'listall', '--format', 'json'], { timeoutMs: options.infoTimeoutMs ?? DEFAULTS.infoTimeoutMs });
  if (r.code !== 0) {
    throw new ArduinoError(
      'toolchain-failed',
      `arduino-cli board listall failed (exit ${r.code}). ${stripAnsi(r.output).split('\n').filter(Boolean).slice(-3).join(' ')}`,
    );
  }
  let boards = [];
  try {
    boards = (JSON.parse(r.output).boards ?? []).map((b) => ({ fqbn: b.fqbn, name: b.name }));
  } catch {
    throw new ArduinoError('toolchain-failed', 'arduino-cli returned board data that could not be read.');
  }
  return { boards: boards.filter((b) => FQBN_RE.test(b.fqbn)) };
}

const SKETCH_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.ino$/;
// The folder name derived from a .ino file, checked by shape for the same reason: it becomes a directory
// inside the temp root, and a name that is not a plain word must never reach path.join.
const SKETCH_BASE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;

/**
 * Put the sketch where arduino-cli expects it: <tmp>/<Name>/<Name>.ino. arduino-cli requires the folder and the
 * main .ino to share a name, and the user's own folder is left untouched.
 */
function stageSketch(buildRoot, req) {
  fs.mkdirSync(buildRoot, { recursive: true });
  if (typeof req?.sketchPath === 'string' && req.sketchPath) {
    const src = req.sketchPath;
    if (!path.isAbsolute(src)) throw new ArduinoError('bad-sketch', 'The sketch folder must be an absolute path.');
    let st;
    try {
      st = fs.statSync(src);
    } catch {
      throw new ArduinoError('bad-sketch', `The sketch folder does not exist: ${src}`);
    }
    if (!st.isDirectory()) throw new ArduinoError('bad-sketch', `${src} is not a folder.`);
    const inos = fs.readdirSync(src).filter((f) => f.toLowerCase().endsWith('.ino'));
    if (!inos.length) throw new ArduinoError('bad-sketch', `${src} has no .ino file in it.`);
    const main = inos.includes(`${path.basename(src)}.ino`) ? `${path.basename(src)}.ino` : inos[0];
    // The name becomes a folder inside the temp root, so it is checked by shape rather than by patching one case:
    // a file called "...ino" strips to '..', and path.join(buildRoot, '..') is the data dir, outside the temp root.
    const name = path.basename(main, '.ino');
    if (!SKETCH_BASE_RE.test(name)) {
      throw new ArduinoError(
        'bad-sketch',
        `The sketch file ${main} cannot be built: a sketch name must be letters, digits, dot, dash or underscore, must not start with a dot, and must be at most 64 characters before .ino.`,
      );
    }
    const dest = path.join(buildRoot, name);
    fs.mkdirSync(dest, { recursive: true });
    // Flat copy: files only. A sketch that carries subfolders (a src/ tree, libraries) is copied as files here and
    // the build will say what it cannot find, rather than us silently building a different shape than the user has.
    // The size cap is the same one the pasted-text branch uses: a folder is not a way around it.
    let copied = 0;
    for (const f of fs.readdirSync(src)) {
      const from = path.join(src, f);
      let st;
      try {
        st = fs.statSync(from);
      } catch {
        // A broken link (or anything else we cannot stat) is the sketch's problem, not a 500 with a system message.
        throw new ArduinoError('bad-sketch', `${f} in ${src} cannot be read: a broken link, or something that is not a file.`);
      }
      if (!st.isFile()) continue;
      copied += st.size;
      if (copied > DEFAULTS.maxSketchBytes) {
        throw new ArduinoError('bad-sketch', `The sketch is larger than ${DEFAULTS.maxSketchBytes} bytes.`);
      }
      fs.copyFileSync(from, path.join(dest, f));
    }
    return { dir: dest, name, main: path.join(dest, main) };
  }
  const name = String(req?.sketchName ?? 'Sketch.ino');
  if (!SKETCH_NAME_RE.test(name)) throw new ArduinoError('bad-sketch', 'The sketch name must look like Name.ino (letters, digits, dot, dash, underscore).');
  const text = String(req?.sketchText ?? '');
  if (!text.trim()) throw new ArduinoError('bad-sketch', 'The sketch is empty.');
  if (Buffer.byteLength(text) > DEFAULTS.maxSketchBytes) throw new ArduinoError('bad-sketch', `The sketch is larger than ${DEFAULTS.maxSketchBytes} bytes.`);
  const base = name.replace(/\.ino$/, '');
  const dir = path.join(buildRoot, base);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text, 'utf8');
  return { dir, name: base, main: path.join(dir, name) };
}

function readHex(outDir, sketchBase) {
  const wanted = `${sketchBase}.ino.hex`;
  const all = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
  const file = all.includes(wanted) ? wanted : all.find((f) => f.endsWith('.hex'));
  if (!file) return null;
  const bytes = fs.readFileSync(path.join(outDir, file));
  return {
    fileName: file,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytesBase64: bytes.toString('base64'),
  };
}

/**
 * Compile a sketch. Returns a result, not an exception, for anything the compiler itself said: a failed build is a
 * normal outcome whose words the user needs. Configuration problems (no toolchain, unknown board, bad sketch) throw.
 */
export async function runArduinoBuild(root, projectsDir, req = {}, options = {}) {
  const bin = resolveArduino(root);
  const fqbn = String(req.fqbn ?? '').trim();
  if (!FQBN_RE.test(fqbn)) {
    throw new ArduinoError('bad-board', 'Pick a board first: a build needs an FQBN such as arduino:avr:uno.');
  }
  const { boards } = await arduinoBoards(root, options);
  if (!boards.some((b) => b.fqbn === fqbn)) {
    const few = boards.slice(0, 6).map((b) => b.fqbn).join(', ');
    throw new ArduinoError(
      'unknown-board',
      boards.length
        ? `No installed core builds for ${fqbn}. Installed cores build: ${few}${boards.length > 6 ? ', ...' : ''}.`
        : 'No board can be built: no core is installed. Install one, for example: arduino-cli core install arduino:avr',
    );
  }
  const dataDir = options.dataDir ?? path.join(projectsDir, '..');
  fs.mkdirSync(dataDir, { recursive: true });
  const buildRoot = fs.mkdtempSync(path.join(dataDir, 'arduino-build-'));
  const outDir = path.join(buildRoot, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const timeoutMs = options.timeoutMs ?? DEFAULTS.buildTimeoutMs;
  try {
    const staged = stageSketch(buildRoot, req);
    const r = await run(bin.path, ['compile', '--fqbn', fqbn, '--output-dir', outDir, staged.dir], {
      timeoutMs,
      maxBytes: options.maxBytes ?? DEFAULTS.maxOutputBytes,
      signal: options.signal,
    });
    const log = stripAnsi(r.output) + (r.truncated ? `\n[output truncated at ${DEFAULTS.maxOutputBytes} bytes]` : '');
    // The compiler saw our temp copy; the user sees their own file name. The row keeps the line and column, which are
    // the same in both files because the copy is byte-for-byte.
    const diagnostics = parseDiagnostics(log).map((d) => ({
      ...d,
      file: d.file.startsWith(staged.dir + path.sep) ? d.file.slice(staged.dir.length + 1) : d.file,
    }));
    if (r.timedOut) {
      throw new ArduinoError('timeout', `The build timed out after ${Math.round(timeoutMs / 1000)} s and was stopped.\n${log.split('\n').slice(-20).join('\n')}`);
    }
    if (r.canceled) throw new ArduinoError('canceled', 'Build canceled.');
    if (r.code !== 0) return { ok: false, fqbn, reason: 'build-failed', log, diagnostics, exitCode: r.code };
    const hex = readHex(outDir, staged.name);
    if (!hex) return { ok: false, fqbn, reason: 'no-hex', log, diagnostics, exitCode: r.code };
    const sizeLine = log.split('\n').find((l) => /Sketch uses/i.test(l)) ?? null;
    return { ok: true, fqbn, log, diagnostics, exitCode: r.code, hex, sketchName: `${staged.name}.ino`, sizeLine };
  } finally {
    try {
      fs.rmSync(buildRoot, { recursive: true, force: true });
    } catch {
      /* a temp folder we cannot remove is not a build failure */
    }
  }
}

/** Where the UI can find the install hint without importing the module's internals. */
export const arduinoInstallHint = () => INSTALL_HINT;
