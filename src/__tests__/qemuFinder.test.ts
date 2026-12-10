// The QEMU finder behind the Raspberry Pi boards (Phase 0 of docs/PLAN-RASPBERRY-PI.md). Every case here runs a stand-in program
// on this machine: no QEMU is installed, none is downloaded, and no machine is started. The stand-ins are real executables in a
// temporary directory, so the search, the spawn and the version parse are all the production ones.
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  QEMU_MIN_VERSION, describeFinding, findQemu, installCommand, parseQemuVersion, qemuCandidates, versionIsSupported,
} from '../simulation/qemu/finder';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** A directory holding an executable that prints `output` and exits with `code`. */
function standIn(output: string, code = 0): string {
  const dir = mkdtempSync(join(tmpdir(), 'qemu-standin-'));
  dirs.push(dir);
  const file = join(dir, 'qemu-system-aarch64');
  writeFileSync(file, `#!/bin/sh\necho '${output.replace(/'/g, `'\\''`)}'\nexit ${code}\n`);
  chmodSync(file, 0o755);
  return dir;
}
function emptyDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'qemu-empty-'));
  dirs.push(dir);
  return dir;
}

describe('parseQemuVersion', () => {
  it('reads the version out of the line QEMU prints', () => {
    expect(parseQemuVersion('QEMU emulator version 9.2.1 (v9.2.1-dirty)')).toMatchObject({ major: 9, minor: 2, patch: 1, text: '9.2.1' });
    expect(parseQemuVersion('QEMU emulator version 10.0.0\nCopyright (c) 2003-2025')).toMatchObject({ major: 10, minor: 0, patch: 0 });
    expect(parseQemuVersion('QEMU emulator version 9.1')).toMatchObject({ major: 9, minor: 1, patch: 0 });
  });
  it('refuses anything that is not that line, instead of guessing a number', () => {
    expect(parseQemuVersion('')).toBeNull();
    expect(parseQemuVersion('qemu: command not found')).toBeNull();
    expect(parseQemuVersion('version 9.2.1')).toBeNull();
    expect(parseQemuVersion('QEMU PC emulator version 8.2.2')).toBeNull();
  });
});

describe('the version floor is the plan\'s 9.0', () => {
  it('9.0 is ready, 8.99 is not, newer is ready', () => {
    expect(QEMU_MIN_VERSION).toEqual({ major: 9, minor: 0 });
    expect(versionIsSupported({ major: 9, minor: 0, patch: 0, text: '9.0.0' })).toBe(true);
    expect(versionIsSupported({ major: 9, minor: 1, patch: 0, text: '9.1.0' })).toBe(true);
    expect(versionIsSupported({ major: 10, minor: 0, patch: 0, text: '10.0.0' })).toBe(true);
    expect(versionIsSupported({ major: 8, minor: 99, patch: 0, text: '8.99.0' })).toBe(false);
    expect(versionIsSupported({ major: 8, minor: 2, patch: 2, text: '8.2.2' })).toBe(false);
  });
});

describe('finding QEMU', () => {
  it('finds a copy on PATH and reports it ready', () => {
    const dir = standIn('QEMU emulator version 9.2.1 (v9.2.1-dirty)');
    const f = findQemu({ pathEnv: dir });
    expect(f).toMatchObject({ state: 'ready', program: join(dir, 'qemu-system-aarch64') });
    expect(f.state === 'ready' && f.version.text).toBe('9.2.1');
    expect(describeFinding(f, 'linux')).toBe(`QEMU 9.2.1 at ${join(dir, 'qemu-system-aarch64')}.`);
  });

  it('names an old copy as too old, with the command that updates it', () => {
    const f = findQemu({ pathEnv: standIn('QEMU emulator version 8.2.2') });
    expect(f.state).toBe('too-old');
    expect(describeFinding(f, 'linux')).toContain('older than 9.0');
    expect(describeFinding(f, 'linux')).toContain('sudo apt install qemu-system-arm qemu-system-aarch64');
    expect(describeFinding(f, 'darwin')).toContain('brew install qemu');
  });

  it('says QEMU is not installed when there is nothing to run, and never claims otherwise', () => {
    const f = findQemu({ pathEnv: emptyDir() });
    expect(f).toEqual({ state: 'missing' });
    const line = describeFinding(f, 'linux');
    expect(line).toContain('QEMU is not installed');
    expect(line).toContain('sudo apt install');
    expect(line).not.toMatch(/can boot|is ready/i);
  });

  it('the user\'s copy wins over an older copy on PATH', () => {
    const oldPath = standIn('QEMU emulator version 8.2.2');
    const mine = standIn('QEMU emulator version 9.2.0');
    const f = findQemu({ pathEnv: oldPath, userPath: mine });
    expect(f).toMatchObject({ state: 'ready', program: join(mine, 'qemu-system-aarch64') });
  });

  it('a user path that is the program itself works too', () => {
    const dir = standIn('QEMU emulator version 9.2.1');
    const f = findQemu({ pathEnv: emptyDir(), userPath: join(dir, 'qemu-system-aarch64') });
    expect(f).toMatchObject({ state: 'ready', program: join(dir, 'qemu-system-aarch64') });
  });

  it('a user path that is a folder holding no QEMU reads as missing, not as a program that cannot run', () => {
    const dir = emptyDir();
    const f = findQemu({ pathEnv: emptyDir(), userPath: dir });
    expect(f.state).toBe('missing');
    const line = describeFinding(f, 'linux');
    expect(line).toContain('QEMU is not installed');
    expect(line).toContain('sudo apt install');
    expect(line).not.toContain(dir);
  });

  it('a program that runs but prints no version is unusable, and its output is quoted', () => {
    const f = findQemu({ pathEnv: standIn('not qemu at all') });
    expect(f.state).toBe('unusable');
    expect(f.state === 'unusable' && f.why).toContain('not qemu at all');
    expect(describeFinding(f, 'linux')).toContain('not a QEMU this app can use');
  });

  it('a program that fails to run is unusable, not missing', () => {
    const f = findQemu({ pathEnv: standIn('QEMU emulator version 9.2.1', 3) });
    expect(f.state).toBe('unusable');
    expect(f.state === 'unusable' && f.why).toMatch(/could not be run/);
  });

  it('a file that is there but not executable is unusable with its reason, never ready and never missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qemu-noexec-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'qemu-system-aarch64'), '#!/bin/sh\necho "QEMU emulator version 9.2.1"\n');
    chmodSync(join(dir, 'qemu-system-aarch64'), 0o644);
    const f = findQemu({ pathEnv: dir });
    expect(f.state).not.toBe('ready');
    expect(f.state).not.toBe('missing');
    expect(f.state).toBe('unusable');
    expect(f.state === 'unusable' && f.why).toMatch(/not executable/);
  });

  it('an old copy does not hide a usable one further along PATH', () => {
    const oldDir = standIn('QEMU emulator version 8.2.2');
    const newDir = standIn('QEMU emulator version 9.2.1');
    const f = findQemu({ pathEnv: [oldDir, newDir].join(delimiter) });
    expect(f.state).toBe('ready');
    expect(f.state === 'ready' && f.program).toBe(join(newDir, 'qemu-system-aarch64'));
  });

  it('when every copy is too old, the newest one is named', () => {
    const older = standIn('QEMU emulator version 8.2.2');
    const newer = standIn('QEMU emulator version 8.9.0');
    const f = findQemu({ pathEnv: [older, newer].join(delimiter) });
    expect(f.state).toBe('too-old');
    expect(f.state === 'too-old' && f.version.text).toBe('8.9.0');
    expect(f.state === 'too-old' && f.program).toBe(join(newer, 'qemu-system-aarch64'));
  });

  it('the search order is the user\'s copy first, then PATH, both programs in each', () => {
    const mine = '/opt/qemu/bin';
    const paths = qemuCandidates({ userPath: mine, pathEnv: ['/usr/bin', '/bin'].join(delimiter) });
    expect(paths.slice(0, 3)).toEqual([join(mine, 'qemu-system-aarch64'), join(mine, 'qemu-system-arm'), mine]);
    expect(paths).toContain(join('/usr/bin', 'qemu-system-aarch64'));
    expect(paths).toContain(join('/bin', 'qemu-system-arm'));
  });
});

describe('the install line is one line per platform', () => {
  it('names the package manager the platform actually has', () => {
    expect(installCommand('darwin')).toBe('brew install qemu');
    expect(installCommand('linux')).toBe('sudo apt install qemu-system-arm qemu-system-aarch64');
    expect(installCommand('win32')).toContain('qemu.weilnetz.de');
    for (const p of ['darwin', 'linux', 'win32'] as NodeJS.Platform[]) expect(installCommand(p)).not.toContain('\n');
  });
});
