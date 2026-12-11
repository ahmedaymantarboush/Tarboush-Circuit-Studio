// Where the app finds QEMU, what version it is, and what it says when it cannot use it. Phase 0 of docs/PLAN-RASPBERRY-PI.md:
// "The app uses the copy on PATH, or a path the user sets, and offers a download only when he asks. It reads the version,
// requires 9.0 or newer, and otherwise says 'install QEMU' with the command. Nothing runs without it."
//
// Nothing in this file starts a machine, opens a port or downloads anything: it locates a program and reports what it found.
// Every answer is one of the four states below, and the "missing" state never pretends QEMU is there. The user's own copy wins
// over PATH, because a person who typed a path means that copy.
//
// The version floor is 9.0 because that is the first release the plan's machine list (raspi0, raspi1ap, raspi2b, raspi3b,
// raspi3ap) is tested against there; a newer copy is fine, an older one is reported as too old rather than tried.

import { execFileSync } from 'node:child_process';
import { accessSync, constants as fsConstants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** The QEMU programs a Raspberry Pi machine can be started with, in the order the finder tries them. arm64 boards (Pi 3, 4, 5)
 * need qemu-system-aarch64; the 32-bit boards (Pi 1, 2, Zero) need qemu-system-arm. Both are shipped by the same package. */
export const QEMU_PROGRAMS = ['qemu-system-aarch64', 'qemu-system-arm'] as const;

/** The oldest QEMU this app will use, from docs/PLAN-RASPBERRY-PI.md ("requires 9.0 or newer"). */
export const QEMU_MIN_VERSION = { major: 9, minor: 0 } as const;

export type QemuVersion = { major: number; minor: number; patch: number; text: string };

export type QemuFinding =
  /** A usable copy: version at or above the floor. */
  | { state: 'ready'; program: string; version: QemuVersion }
  /** A copy exists but is older than the floor. It is named, not hidden, so the line can say what to upgrade. */
  | { state: 'too-old'; program: string; version: QemuVersion }
  /** A program was found where the user pointed or on PATH, but it could not be run or its version could not be read. */
  | { state: 'unusable'; program: string; why: string }
  /** Nothing to run. */
  | { state: 'missing' };

export interface QemuSearch {
  /** What the user set in the app, if anything: a path to a qemu-system-* program, or a directory holding one. */
  userPath?: string;
  /** The PATH to search. Defaults to process.env.PATH; the parameter exists so a test does not depend on the host. */
  pathEnv?: string;
  /** Runs a program with --version and returns its output. Defaults to the real spawn; a test passes a stand-in. */
  runVersion?: (program: string) => string;
  /** Is this path a file this process can execute? Defaults to the real check. */
  canExecute?: (path: string) => boolean;
  /** Which platform's install line to give. Defaults to process.platform. */
  platform?: NodeJS.Platform;
}

/** "QEMU emulator version 9.2.1 (v9.2.1-dirty)" and "QEMU emulator version 8.2.2" both parse; anything else does not.
 * The line is QEMU's own: system/vl.c prints "QEMU emulator version " QEMU_FULL_VERSION for -version and --version (read
 * 2026-12-10), so the parse is against the program's format, not against a remembered one. */
export function parseQemuVersion(output: string): QemuVersion | null {
  const m = /QEMU emulator version (\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3] ?? 0), text: m[0].replace('QEMU emulator version ', '') };
}

/** True when this version is at or above QEMU_MIN_VERSION. Compared numerically: 9.0.0 is ready, 8.99.0 is not. */
export function versionIsSupported(v: QemuVersion): boolean {
  if (v.major !== QEMU_MIN_VERSION.major) return v.major > QEMU_MIN_VERSION.major;
  return v.minor >= QEMU_MIN_VERSION.minor;
}

/** The command that installs QEMU. One line, the one the plan promises to show. The Linux line is Debian's and Ubuntu's
 * package manager: the distribution is not detected here, so it is that command for those systems, not for every Linux. */
export function installCommand(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return 'brew install qemu';
  if (platform === 'win32') return 'download the installer from https://qemu.weilnetz.de/';
  return 'sudo apt install qemu-system-arm qemu-system-aarch64';
}

function defaultCanExecute(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function defaultRunVersion(program: string): string {
  return execFileSync(program, ['--version'], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** The paths a user-set value points at: the value itself, and each QEMU program inside it when it is a directory. */
function userCandidates(userPath: string): string[] {
  const out: string[] = [];
  for (const program of QEMU_PROGRAMS) out.push(join(userPath, program));
  out.push(userPath);
  return out;
}

/** The paths to try, in order: the user's copy first, then PATH. */
export function qemuCandidates(search: QemuSearch = {}): string[] {
  const out: string[] = [];
  if (search.userPath) out.push(...userCandidates(search.userPath));
  const pathEnv = search.pathEnv ?? process.env.PATH ?? '';
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    for (const program of QEMU_PROGRAMS) out.push(join(dir, program));
  }
  return out;
}

/**
 * Find a QEMU the app can use. A usable copy wins wherever it sits, so an older copy earlier in the search does not hide a
 * newer one behind it. A candidate that exists but cannot be run, or that runs and prints nothing the parser understands, is
 * 'unusable' with the reason, never 'missing' and never 'ready'; 'missing' means no file of that name was found anywhere
 * searched. When every copy found is older than the floor, the newest of them is named, because that is the one whose upgrade
 * is nearest.
 */
export function findQemu(search: QemuSearch = {}): QemuFinding {
  const canExecute = search.canExecute ?? defaultCanExecute;
  const runVersion = search.runVersion ?? defaultRunVersion;
  let firstUnusable: { program: string; why: string } | undefined;
  let newestOld: { program: string; version: QemuVersion } | undefined;
  for (const candidate of qemuCandidates(search)) {
    if (!canExecute(candidate)) {
      // Not runnable, which is not the same as absent: only a candidate that is really there can be called unusable.
      if (firstUnusable === undefined && exists(candidate)) {
        firstUnusable = { program: candidate, why: 'it is not executable' };
      }
      continue;
    }
    let output: string;
    try {
      output = runVersion(candidate);
    } catch (e) {
      firstUnusable ??= { program: candidate, why: `it could not be run (${e instanceof Error ? e.message : String(e)})` };
      continue;
    }
    const version = parseQemuVersion(output);
    if (!version) {
      firstUnusable ??= { program: candidate, why: `it printed no QEMU version: ${JSON.stringify(output.slice(0, 120))}` };
      continue;
    }
    if (versionIsSupported(version)) return { state: 'ready', program: candidate, version };
    if (newestOld === undefined || compareVersions(version, newestOld.version) > 0) newestOld = { program: candidate, version };
  }
  if (newestOld) return { state: 'too-old', ...newestOld };
  return firstUnusable ? { state: 'unusable', ...firstUnusable } : { state: 'missing' };
}

/** Numeric comparison of two parsed versions: positive when a is newer than b. */
function compareVersions(a: QemuVersion, b: QemuVersion): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/** Is there a file at this path? A directory is not a program: the user path may be a folder holding one, and an empty or
 * wrong folder is the ordinary user mistake, so it must read as missing rather than as a program that cannot be run. */
function exists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The one plain-language line the app shows for a finding. It names what was found and where, and when something is wrong it
 * gives the command that fixes it. No line claims a board can boot: this function only reports QEMU itself.
 */
export function describeFinding(finding: QemuFinding, platform: NodeJS.Platform = process.platform): string {
  switch (finding.state) {
    case 'ready':
      return `QEMU ${finding.version.text} at ${finding.program}.`;
    case 'too-old':
      return `QEMU ${finding.version.text} at ${finding.program} is older than ${QEMU_MIN_VERSION.major}.${QEMU_MIN_VERSION.minor}, which the Raspberry Pi boards need. Update it: ${installCommand(platform)}`;
    case 'unusable':
      return `The program at ${finding.program} is not a QEMU this app can use: ${finding.why}. Install QEMU: ${installCommand(platform)}`;
    case 'missing':
      return `QEMU is not installed, and the Raspberry Pi boards need it. Install it: ${installCommand(platform)}`;
  }
}
