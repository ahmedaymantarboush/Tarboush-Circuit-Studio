// Third-party tool discovery. Resolution order for each tool:
//   1. user override   (tools.local.json, set from the UI or `npm run tools -- set <id> <path>`)
//   2. env variable    (STUDIO_TOOL_<ID>, e.g. STUDIO_TOOL_ARDUINO_CLI)
//   3. bundled copy    (vendor/tools/<id>/[bin/]<exe>)  <- drop a portable toolchain here to work offline
//   4. system PATH
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const TOOLS = [
  { id: 'git', label: 'Git', exe: 'git', purpose: 'Clone / commit / push projects' },
  { id: 'gh', label: 'GitHub CLI', exe: 'gh', purpose: 'Reuse an existing GitHub login (optional)' },
  { id: 'arduino-cli', label: 'Arduino CLI', exe: 'arduino-cli', purpose: 'Compile Arduino sketches to .hex / .bin' },
  { id: 'avr-gcc', label: 'AVR GCC', exe: 'avr-gcc', purpose: 'Compile C/C++ for AVR (ATmega / ATtiny)' },
  { id: 'avr-objcopy', label: 'AVR objcopy', exe: 'avr-objcopy', purpose: 'ELF to Intel HEX for AVR' },
  { id: 'avrdude', label: 'avrdude', exe: 'avrdude', purpose: 'Flash AVR boards over USB' },
  { id: 'arm-none-eabi-gcc', label: 'ARM GCC', exe: 'arm-none-eabi-gcc', purpose: 'Compile for RP2040 / STM32 / Cortex-M' },
  { id: 'openocd', label: 'OpenOCD', exe: 'openocd', purpose: 'Flash / debug ARM over SWD' },
  { id: 'python3', label: 'Python 3', exe: process.platform === 'win32' ? 'python' : 'python3', purpose: 'MicroPython tools, esptool' },
  { id: 'esptool', label: 'esptool', exe: 'esptool.py', purpose: 'Flash ESP8266 / ESP32 boards' },
  { id: 'idf', label: 'ESP-IDF (idf.py)', exe: 'idf.py', purpose: 'Build ESP-IDF projects' },
  { id: 'qemu-xtensa', label: 'QEMU (Xtensa)', exe: 'qemu-system-xtensa', purpose: 'Run ESP32 firmware in an emulator' },
];

const exeNames = (exe) =>
  process.platform === 'win32' ? [exe + '.exe', exe + '.cmd', exe + '.bat', exe] : [exe];

function isExecutable(p) {
  try {
    if (!fs.statSync(p).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function searchDirs(dirs, exe) {
  for (const d of dirs) for (const n of exeNames(exe)) {
    const p = path.join(d, n);
    if (isExecutable(p)) return p;
  }
  return null;
}

export function readOverrides(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'tools.local.json'), 'utf8'));
  } catch {
    return {};
  }
}

export function setOverride(root, id, value) {
  if (!TOOLS.some((t) => t.id === id)) throw new Error(`Unknown tool "${id}"`);
  const file = path.join(root, 'tools.local.json');
  const cur = readOverrides(root);
  if (value) {
    if (!path.isAbsolute(value)) throw new Error('Path must be absolute');
    if (!isExecutable(value)) throw new Error(`Not an executable file: ${value}`);
    cur[id] = value;
  } else {
    delete cur[id];
  }
  fs.writeFileSync(file, JSON.stringify(cur, null, 2) + '\n');
}

export function resolveTool(root, tool) {
  const override = readOverrides(root)[tool.id];
  if (override) {
    return isExecutable(override)
      ? { source: 'override', path: override }
      : { source: 'missing', path: null, note: `Override no longer exists: ${override}` };
  }
  const envVal = process.env[`STUDIO_TOOL_${tool.id.toUpperCase().replace(/-/g, '_')}`];
  if (envVal && isExecutable(envVal)) return { source: 'env', path: envVal };
  const bundledBase = path.join(root, 'vendor', 'tools', tool.id);
  const bundled = searchDirs([path.join(bundledBase, 'bin'), bundledBase], tool.exe);
  if (bundled) return { source: 'bundled', path: bundled };
  const sys = searchDirs((process.env.PATH ?? '').split(path.delimiter).filter(Boolean), tool.exe);
  if (sys) return { source: 'system', path: sys };
  return { source: 'missing', path: null };
}

function version(p, args) {
  return new Promise((resolve) => {
    execFile(p, args, { timeout: 3000, windowsHide: true }, (err, out, errOut) => {
      const text = String(out || errOut || '').trim().split('\n')[0];
      resolve(err && !text ? undefined : text.slice(0, 120));
    });
  });
}

export async function listTools(root) {
  return Promise.all(
    TOOLS.map(async (t) => {
      const r = resolveTool(root, t);
      return { id: t.id, label: t.label, purpose: t.purpose, ...r, version: r.path ? await version(r.path, t.id === 'arduino-cli' ? ['version'] : ['--version']) : undefined };
    }),
  );
}

export function requireTool(root, id) {
  const t = TOOLS.find((x) => x.id === id);
  const r = t && resolveTool(root, t);
  if (!r?.path) throw new Error(`${t?.label ?? id} not found. Install it, or set its path in Settings → Toolchain.`);
  return r.path;
}
