// Build a project with the user's OWN, already installed ESP-IDF.
// Written from the public ESP-IDF docs (Get Started, export scripts, idf.py reference) only.
//
// Rules this file enforces (Security conditions Q1):
//  - IDF_PATH is a setting the user chooses (tools.local.json, key "IDF_PATH"). Never guessed or scanned for,
//    and the process environment's IDF_PATH is ignored.
//  - No downloads, installs or network calls. Nothing here fetches anything.
//  - Only a fixed allowlist of idf.py invocations, spawned with an args array, never a shell string.
//    The one shell use is a CONSTANT script that sources export.sh; the paths reach it as environment
//    values, never spliced into the script text.
//  - The child gets a minimal environment, not a copy of ours.
//  - Wall-clock timeout, output byte cap, whole process tree killed on timeout or cancel.
//
// Honest limits (read before relying on this):
//  - `confirmed` in runIdf is a DRIFT PIN, not user consent. It only proves the caller saw the path and version
//    that idfInfo() reported and that they have not changed since. Whoever calls the API can send it; the real
//    consent is the user choosing IDF_PATH and the UI showing it before the first build.
//  - TOCTOU: idfInfo() and runIdf() each source export.sh, and the folder can change between them and between
//    runIdf's checks and the spawn. The version pin narrows that window; it does not close it.
//  - idf.py runs the project's CMake files and any component scripts: building a project executes that
//    project's code with the user's rights. Only build projects you trust. The cleaned env limits what leaks
//    (no tokens/proxies); it is not a sandbox.
//  - Runs only inside the project folder; a path that escapes the workspace is refused.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { readOverrides } from './tools.mjs';

export const IDF_KEY = 'IDF_PATH';
export const IDF_TOOLS_KEY = 'IDF_TOOLS_PATH';

export const IDF_TARGETS = ['esp32', 'esp32s2', 'esp32s3', 'esp32c2', 'esp32c3', 'esp32c5', 'esp32c6', 'esp32c61', 'esp32h2', 'esp32p4'];

export class IdfError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const DEFAULTS = {
  exportTimeoutMs: 60_000,
  versionTimeoutMs: 15_000,
  buildTimeoutMs: 15 * 60_000,
  maxOutputBytes: 256 * 1024,
};

// ---- settings ------------------------------------------------------------

function writeSetting(root, key, value) {
  const file = path.join(root, 'tools.local.json');
  const cur = readOverrides(root);
  if (value) cur[key] = value;
  else delete cur[key];
  fs.writeFileSync(file, JSON.stringify(cur, null, 2) + '\n');
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}
function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * IDF_PATH must not live inside the app's repo root or the projects folder. A cloned project could carry
 * its own export.sh and tools/idf.py, and idfInfo() SOURCES export.sh (to read the version/PATH) before the
 * user has confirmed anything. So an IDF_PATH in a place a project can write to is refused everywhere
 * (setting it, reading info, building), not just when it is saved.
 */
function assertNotInUntrustedPlace(p, forbidden) {
  let real;
  try {
    real = fs.realpathSync(p);
  } catch {
    return; // missing folders are reported elsewhere
  }
  for (const f of forbidden) {
    if (!f) continue;
    let base;
    try {
      base = fs.realpathSync(f);
    } catch {
      continue;
    }
    if (real === base || real.startsWith(base + path.sep)) {
      throw new IdfError('bad-path', `IDF_PATH ${p} is inside ${base}, which projects can write to. Choose an ESP-IDF folder outside this app and its projects.`);
    }
  }
}

function checkInstallDir(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new IdfError('bad-path', 'IDF_PATH must be an absolute folder path.');
  if (p.includes('\0')) throw new IdfError('bad-path', 'IDF_PATH is not a valid path.');
  if (!isDir(p)) throw new IdfError('not-installed', `ESP-IDF not found: ${p} is not a folder. Pick the folder you installed ESP-IDF into.`);
  if (!isFile(path.join(p, 'export.sh')) || !isFile(path.join(p, 'tools', 'idf.py'))) {
    throw new IdfError('bad-path', `${p} does not look like an ESP-IDF folder (export.sh or tools/idf.py is missing). Check the IDF_PATH setting.`);
  }
}

/** User chooses the folder. Pass null/empty to clear. */
export function setIdfPath(root, value, projectsDir) {
  if (!value) return writeSetting(root, IDF_KEY, null);
  checkInstallDir(value);
  assertNotInUntrustedPlace(value, [root, projectsDir]);
  writeSetting(root, IDF_KEY, value);
}

export function setIdfToolsPath(root, value) {
  if (!value) return writeSetting(root, IDF_TOOLS_KEY, null);
  if (!path.isAbsolute(value) || !isDir(value)) throw new IdfError('bad-path', 'IDF_TOOLS_PATH must be an existing absolute folder.');
  writeSetting(root, IDF_TOOLS_KEY, value);
}

/** The ONLY source of IDF_PATH: the user's saved setting. */
export function getIdfPath(root) {
  const v = readOverrides(root)[IDF_KEY];
  return typeof v === 'string' && v ? v : null;
}

function toolsPath(root, home) {
  const v = readOverrides(root)[IDF_TOOLS_KEY];
  return typeof v === 'string' && v ? v : path.join(home, '.espressif');
}

// ---- environment ---------------------------------------------------------

/** Minimal base env: system PATH, HOME, locale. Nothing else from our process. */
export function baseEnv(src = process.env) {
  const env = {};
  for (const k of ['PATH', 'HOME', 'LANG', 'LC_ALL']) if (typeof src[k] === 'string') env[k] = src[k];
  if (!env.HOME) env.HOME = os.homedir();
  if (!env.PATH) env.PATH = '/usr/bin:/bin';
  return env;
}

const EXPORTED_KEYS = ['PATH', 'IDF_PYTHON_ENV_PATH', 'ESP_IDF_VERSION', 'OPENOCD_SCRIPTS'];

// Constant script text. The install folder arrives as $IDF_PATH in the environment.
const EXPORT_SCRIPT = [
  '. "$IDF_PATH/export.sh" || exit 97',
  'printf "%s\\0" "PATH=$PATH" "IDF_PYTHON_ENV_PATH=$IDF_PYTHON_ENV_PATH" "ESP_IDF_VERSION=$ESP_IDF_VERSION" "OPENOCD_SCRIPTS=$OPENOCD_SCRIPTS" >&3',
].join('\n');

// ---- bounded process runner ---------------------------------------------

function killTree(child) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

/**
 * Spawn with an args array and no shell. Returns { code, signal, output, truncated, timedOut, canceled, extra }.
 * `extra` is the content of the optional 4th pipe (fd 3).
 */
export function runLimited(cmd, args, { cwd, env, timeoutMs, maxBytes, signal, wantFd3 = false }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        env,
        shell: false,
        detached: process.platform !== 'win32',
        windowsHide: true,
        stdio: wantFd3 ? ['ignore', 'pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      return reject(e);
    }
    const chunks = [];
    let bytes = 0;
    let truncated = false;
    let timedOut = false;
    let canceled = false;
    const fd3 = [];
    const take = (d) => {
      if (bytes >= maxBytes) {
        truncated = true;
        return;
      }
      const room = maxBytes - bytes;
      if (d.length > room) {
        chunks.push(d.subarray(0, room));
        bytes += room;
        truncated = true;
      } else {
        chunks.push(d);
        bytes += d.length;
      }
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    if (wantFd3) {
      let n = 0;
      child.stdio[3].on('data', (d) => {
        n += d.length;
        if (n <= 64 * 1024) fd3.push(d);
      });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    const onAbort = () => {
      canceled = true;
      killTree(child);
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code, sig) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({
        code,
        signal: sig,
        output: Buffer.concat(chunks).toString('utf8'),
        truncated,
        timedOut,
        canceled,
        extra: Buffer.concat(fd3).toString('utf8'),
      });
    });
  });
}

const tailLines = (text, n = 20) => text.split('\n').filter((l) => l.trim()).slice(-n).join('\n');

// ---- allowlist -----------------------------------------------------------

/** Maps a request to a fixed idf.py argument array, or refuses it. */
export function allowedArgs(command, target) {
  switch (command) {
    case 'build':
      return ['build'];
    case 'size':
      return ['size'];
    case 'set-target':
      if (typeof target !== 'string' || !IDF_TARGETS.includes(target)) {
        throw new IdfError('not-allowed', `Target must be one of: ${IDF_TARGETS.join(', ')}.`);
      }
      return ['set-target', target];
    default:
      throw new IdfError('not-allowed', 'Only set-target, build and size are allowed.');
  }
}

// ---- project folder ------------------------------------------------------

/** Resolve a project folder strictly inside projectsDir (symlinks included). */
export function resolveProjectDir(projectsDir, folder) {
  if (typeof folder !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(folder) || folder.includes('..')) {
    throw new IdfError('path-escape', 'Invalid project folder name.');
  }
  const base = fs.realpathSync(projectsDir);
  const dir = path.join(base, folder);
  let real;
  try {
    real = fs.realpathSync(dir);
  } catch {
    throw new IdfError('no-project', `Project folder not found: ${folder}`);
  }
  if (real !== dir && !real.startsWith(base + path.sep)) throw new IdfError('path-escape', 'The project folder resolves outside the workspace. Refused.');
  if (!real.startsWith(base + path.sep)) throw new IdfError('path-escape', 'The project folder is outside the workspace. Refused.');
  return real;
}

function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// ---- export step ---------------------------------------------------------

async function runExport(root, idfPath, opts) {
  const base = baseEnv(opts.env);
  const env = { ...base, IDF_PATH: idfPath, IDF_TOOLS_PATH: toolsPath(root, base.HOME) };
  let r;
  try {
    r = await runLimited('bash', ['-c', EXPORT_SCRIPT, 'idf-export'], {
      cwd: idfPath,
      env,
      timeoutMs: opts.exportTimeoutMs,
      maxBytes: opts.maxOutputBytes,
      signal: opts.signal,
      wantFd3: true,
    });
  } catch (e) {
    if (e?.code === 'ENOENT') throw new IdfError('export-failed', 'Could not run the ESP-IDF export step: bash was not found on this system.');
    throw new IdfError('export-failed', `Could not run the ESP-IDF export step: ${e?.message ?? e}`);
  }
  if (r.timedOut) throw new IdfError('timeout', 'The ESP-IDF export step timed out and was stopped.');
  if (r.canceled) throw new IdfError('canceled', 'Canceled.');
  const exported = {};
  for (const item of r.extra.split('\0')) {
    const i = item.indexOf('=');
    if (i > 0 && EXPORTED_KEYS.includes(item.slice(0, i)) && item.slice(i + 1)) exported[item.slice(0, i)] = item.slice(i + 1);
  }
  if (r.code !== 0 || !exported.PATH) {
    throw new IdfError('export-failed', `The ESP-IDF export step failed (exit ${r.code}). Run the install script of this ESP-IDF once, then try again.\n${tailLines(r.output)}`);
  }
  return { env: { ...env, ...exported }, base };
}

function findOnPath(pathVar, exe) {
  for (const d of String(pathVar).split(path.delimiter).filter(Boolean)) {
    const p = path.join(d, exe);
    try {
      if (fs.statSync(p).isFile()) {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      }
    } catch {
      /* next */
    }
  }
  return null;
}

function readVersionFile(idfPath) {
  try {
    const v = fs.readFileSync(path.join(idfPath, 'version.txt'), 'utf8').trim().split('\n')[0];
    return v ? v.slice(0, 80) : null;
  } catch {
    return null;
  }
}

// ---- public API ----------------------------------------------------------

/**
 * Path and version to show the user BEFORE the first build.
 * @returns {Promise<{idfPath:string, version:string, toolsPath:string}>}
 */
// NOTE: idfInfo itself RUNS the install's export.sh (it needs the derived PATH and version), before the user
// has confirmed. That is why IDF_PATH is only ever the user's own saved setting, and never inside the repo
// or the projects folder (see assertNotInUntrustedPlace). Pass options.projectsDir so that check covers it.
export async function idfInfo(root, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const idfPath = getIdfPath(root);
  if (!idfPath) throw new IdfError('not-configured', 'ESP-IDF is not set up. Choose your ESP-IDF folder (IDF_PATH) in Settings → Toolchain.');
  checkInstallDir(idfPath);
  assertNotInUntrustedPlace(idfPath, [root, opts.projectsDir]); // must run before anything sources export.sh
  let version = readVersionFile(idfPath);
  const ex = await runExport(root, idfPath, opts);
  if (!version) {
    const idfPy = findOnPath(ex.env.PATH, 'idf.py');
    if (idfPy) {
      try {
        const r = await runLimited(idfPy, ['--version'], { cwd: idfPath, env: ex.env, timeoutMs: opts.versionTimeoutMs, maxBytes: 8 * 1024, signal: opts.signal });
        if (r.code === 0) version = (r.output.split('\n').find((l) => l.trim()) ?? '').trim().slice(0, 80) || null;
      } catch {
        /* reported as unknown below */
      }
    }
  }
  return { idfPath, version: version ?? 'unknown', toolsPath: ex.env.IDF_TOOLS_PATH };
}

/**
 * Run one allowlisted idf.py command inside a project folder.
 * `confirmed` must be the {idfPath, version} the user was shown by idfInfo(); a mismatch refuses the build.
 * @returns {Promise<{ok:true, header:string, log:string, truncated:boolean, bin?:string}>}
 */
export async function runIdf(root, projectsDir, req, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const args = allowedArgs(req?.command, req?.target);
  const projectDir = resolveProjectDir(projectsDir, req?.folder);
  const idfPath = getIdfPath(root);
  if (!idfPath) throw new IdfError('not-configured', 'ESP-IDF is not set up. Choose your ESP-IDF folder (IDF_PATH) in Settings → Toolchain.');
  checkInstallDir(idfPath);
  assertNotInUntrustedPlace(idfPath, [root, projectsDir]);
  const info = await idfInfo(root, { ...opts, projectsDir });
  const c = req?.confirmed;
  if (!c || c.idfPath !== info.idfPath || c.version !== info.version) {
    throw new IdfError('not-confirmed', `Confirm this ESP-IDF before building: ${info.idfPath} (version ${info.version}).`);
  }
  const ex = await runExport(root, idfPath, opts);
  const idfPy = findOnPath(ex.env.PATH, 'idf.py');
  if (!idfPy) throw new IdfError('export-failed', 'The ESP-IDF export step ran but idf.py was not found on the resulting PATH.');

  const header = [
    'ESP-IDF build',
    `IDF_PATH: ${info.idfPath}`,
    `IDF version: ${info.version}`,
    `Project: ${path.basename(projectDir)}`,
    `Command: idf.py ${args.join(' ')}`,
    '----',
  ].join('\n');

  const r = await runLimited(idfPy, args, { cwd: projectDir, env: ex.env, timeoutMs: opts.buildTimeoutMs, maxBytes: opts.maxOutputBytes, signal: opts.signal });
  let log = r.output;
  if (r.truncated) log += `\n[output truncated at ${opts.maxOutputBytes} bytes]`;
  if (r.timedOut) throw new IdfError('timeout', `The build timed out after ${Math.round(opts.buildTimeoutMs / 1000)} s and was stopped.\n${header}\n${tailLines(log)}`);
  if (r.canceled) throw new IdfError('canceled', 'Build canceled.');
  if (r.code !== 0) throw new IdfError('build-failed', `The build failed (exit ${r.code}). Last lines:\n${tailLines(log)}`);

  const out = { ok: true, header, log, truncated: r.truncated };
  if (args[0] === 'build') {
    const bin = findAppBin(projectDir);
    if (bin) out.bin = bin; // relative to the project folder, for the firmware upload path
  }
  return out;
}

/** build/<project_name>.bin from project_description.json, kept inside the project folder. */
function findAppBin(projectDir) {
  const buildDir = path.join(projectDir, 'build');
  try {
    const desc = JSON.parse(fs.readFileSync(path.join(buildDir, 'project_description.json'), 'utf8'));
    const name = typeof desc.project_name === 'string' ? desc.project_name : '';
    if (/^[A-Za-z0-9._-]+$/.test(name)) {
      const p = path.join(buildDir, `${name}.bin`);
      if (isFile(p) && inside(projectDir, fs.realpathSync(p))) return path.relative(projectDir, p);
    }
  } catch {
    /* fall through */
  }
  return null;
}

// ---- built image for the firmware upload path ------------------------------

export const MAX_MERGED_BYTES = 16 * 1024 * 1024;
const MAX_PART_BYTES = 16 * 1024 * 1024;

/**
 * The flash image a finished `idf.py build` produced, merged the way esptool's merge_bin lays it out: every file in
 * build/flasher_args.json "flash_files" is written at its flash offset into one buffer that is 0xFF everywhere else.
 * (Written from the ESP-IDF build docs: flasher_args.json maps flash offsets to files relative to build/.)
 * Read-only: it reads files and runs nothing. Every file must be a regular file inside the project's build folder.
 * A project without a build, or with a flasher_args.json it cannot read, gets a plain error, never a guess.
 * @returns {{ fileName: string, bytes: Buffer, parts: { offset: number, file: string, size: number }[] }}
 */
export function readBuiltImage(projectsDir, folder) {
  const projectDir = resolveProjectDir(projectsDir, folder);
  const buildDir = path.join(projectDir, 'build');
  const argsFile = path.join(buildDir, 'flasher_args.json');
  let spec;
  try {
    const realBuild = fs.realpathSync(buildDir);
    if (!inside(projectDir, realBuild)) throw new Error('outside');
    if (!isFile(argsFile) || !inside(realBuild, fs.realpathSync(argsFile))) throw new Error('missing');
    if (fs.statSync(argsFile).size > 256 * 1024) throw new Error('large');
    spec = JSON.parse(fs.readFileSync(argsFile, 'utf8'));
  } catch {
    throw new IdfError('no-build', 'No finished build found in this project (build/flasher_args.json is missing or unreadable). Run Build first.');
  }
  const files = spec && typeof spec === 'object' ? spec.flash_files : null;
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw new IdfError('bad-build', 'build/flasher_args.json has no flash_files list.');
  const realBuild = fs.realpathSync(buildDir);
  const parts = [];
  for (const [off, rel] of Object.entries(files)) {
    if (!/^0x[0-9a-fA-F]{1,8}$/.test(off) || typeof rel !== 'string' || rel === '' || rel.includes('\0') || path.isAbsolute(rel)) {
      throw new IdfError('bad-build', 'build/flasher_args.json lists an entry this app will not read.');
    }
    const p = path.join(realBuild, rel);
    let real;
    try {
      real = fs.realpathSync(p);
    } catch {
      throw new IdfError('bad-build', `A file listed in flasher_args.json is missing: ${rel}. Run Build again.`);
    }
    if (!inside(realBuild, real) || !isFile(real)) throw new IdfError('bad-build', `A file listed in flasher_args.json is outside the build folder or not a file: ${rel}.`);
    const size = fs.statSync(real).size;
    if (size === 0 || size > MAX_PART_BYTES) throw new IdfError('bad-build', `A file listed in flasher_args.json is empty or too large: ${rel}.`);
    parts.push({ offset: parseInt(off, 16), file: rel, size, real });
  }
  if (parts.length === 0) throw new IdfError('bad-build', 'build/flasher_args.json lists no files.');
  parts.sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].offset < parts[i - 1].offset + parts[i - 1].size) throw new IdfError('bad-build', `Two files in flasher_args.json overlap (${parts[i - 1].file} and ${parts[i].file}).`);
  }
  const last = parts[parts.length - 1];
  const total = last.offset + last.size;
  if (total > MAX_MERGED_BYTES) throw new IdfError('bad-build', `The merged image would be ${total} bytes, over the ${MAX_MERGED_BYTES} byte limit.`);
  const bytes = Buffer.alloc(total, 0xff);
  for (const p of parts) fs.readFileSync(p.real).copy(bytes, p.offset);
  const name = typeof spec.extra_esptool_args?.chip === 'string' ? `${path.basename(projectDir)}-${spec.extra_esptool_args.chip}` : path.basename(projectDir);
  return { fileName: `${name}-merged.bin`, bytes, parts: parts.map(({ offset, file, size }) => ({ offset, file, size })) };
}
