// The board session: finder, image check, board table, console and power off as one object (Phase 1 of docs/PLAN-RASPBERRY-PI.md).
// Every case drives it through its public surface - start, state, lines, write, stop, onState - and none of them reaches inside.
// There is no QEMU here, so the process is a shell stand-in and the finder is injected; the image is built byte by byte in a temp
// file by this test, so the image check runs for real.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBoardSession, type BoardSessionState } from '../simulation/qemu/session';
import type { QemuFinding } from '../simulation/qemu/finder';

const dirs: string[] = [];
const live: { stop: () => Promise<BoardSessionState> }[] = [];
afterEach(async () => {
  for (const s of live.splice(0)) await s.stop();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pi-session-'));
  dirs.push(dir);
  return dir;
}

/** A shell stand-in for QEMU. */
function standIn(body: string): string {
  const file = join(tmpDir(), 'qemu-system-aarch64');
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

const SECTOR = 512;
const START_LBA = 2048;
const BOOT_SECTORS = 256;

/** A minimal but real image: an MBR, one FAT32 boot partition with two FATs of eight sectors, and a root directory. */
function makeImage(files: string[] = ['KERNEL8.IMG']): string {
  const total = (START_LBA + BOOT_SECTORS) * SECTOR;
  const image = Buffer.alloc(total);
  image[510] = 0x55;
  image[511] = 0xaa;
  image[446] = 0x80;
  image[450] = 0x0c;
  image.writeUInt32LE(START_LBA, 454);
  image.writeUInt32LE(BOOT_SECTORS, 458);

  const boot = START_LBA * SECTOR;
  image[boot] = 0xeb;
  image[boot + 1] = 0x3c;
  image[boot + 2] = 0x90;
  image.write('MSWIN4.1', boot + 3, 'latin1');
  image.writeUInt16LE(SECTOR, boot + 11);
  image[boot + 13] = 1;
  image.writeUInt16LE(32, boot + 14);
  image[boot + 16] = 2;
  image[boot + 21] = 0xf8;
  image.writeUInt32LE(BOOT_SECTORS, boot + 32);
  image.writeUInt32LE(8, boot + 36);
  image.writeUInt32LE(2, boot + 44);
  image.write('bootfs     ', boot + 71, 'latin1');
  image.write('FAT32   ', boot + 82, 'latin1');
  image[boot + 510] = 0x55;
  image[boot + 511] = 0xaa;

  const fatStart = boot + 32 * SECTOR;
  image.writeUInt32LE(0x0fffffff, fatStart + 2 * 4);
  const rootStart = boot + (32 + 2 * 8) * SECTOR;
  files.forEach((name, i) => {
    const entry = Buffer.alloc(32, 0);
    const dot = name.lastIndexOf('.');
    entry.write(name.slice(0, dot).toUpperCase().padEnd(8, ' '), 0, 'latin1');
    entry.write(name.slice(dot + 1).toUpperCase().padEnd(3, ' '), 8, 'latin1');
    entry[11] = 0x20;
    entry.copy(image, rootStart + i * 32);
  });

  const path = join(tmpDir(), 'pi-os.img');
  writeFileSync(path, image);
  return path;
}

const ready = (program: string): QemuFinding => ({ state: 'ready', program, version: { major: 9, minor: 2, patch: 0, text: '9.2.0' } });

/** A stand-in guest: a real login prompt, a real password prompt, a real shell prompt, and a power down when asked. */
function politeGuest(record: string): string {
  return standIn(
    'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\n' +
    `printf "%s|%s|%s" "$user" "$pass" "$cmd" > ${record}\n` +
    'printf "[  120.5] reboot: Power down\\n"\nexit 0',
  );
}

/** Wait until the predicate holds, polling for up to five seconds. */
async function waitFor(predicate: () => boolean, ms = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('condition never held');
}

describe('before a start', () => {
  it('is idle, holds no lines and writes nothing', () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ({ state: 'missing' }),
    });
    live.push(session);
    expect(session.state()).toEqual({ state: 'idle' });
    expect(session.lines()).toEqual([]);
    expect(() => session.write('anything')).not.toThrow();
    expect(session.pid()).toBeUndefined();
  });
});

describe('a blocked start', () => {
  it('names the missing QEMU and starts no process', async () => {
    let spawned = false;
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ({ state: 'missing' }),
      spawnFn: ((...args: unknown[]) => { spawned = true; return (undefined as never); }) as never,
    });
    live.push(session);
    const state = await session.start();
    expect(state.state).toBe('blocked');
    if (state.state === 'blocked') expect(state.why).toContain('QEMU is not installed');
    expect(spawned).toBe(false);
  });

  it('refuses an image that is not a Pi image, and starts no process', async () => {
    const bad = join(tmpDir(), 'not-an-image.img');
    writeFileSync(bad, Buffer.alloc(4096, 3));
    let spawned = false;
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: bad,
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready('/bin/true'),
      spawnFn: ((..._args: unknown[]) => { spawned = true; return (undefined as never); }) as never,
    });
    live.push(session);
    const state = await session.start();
    expect(state.state).toBe('blocked');
    if (state.state === 'blocked') expect(state.why).toContain('does not start with a partition table');
    expect(spawned).toBe(false);
  });

  it('refuses a board with no faithful model', async () => {
    const session = createBoardSession({
      boardId: 'pi-5',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready('/bin/true'),
    });
    live.push(session);
    const state = await session.start();
    expect(state.state).toBe('blocked');
    if (state.state === 'blocked') expect(state.why).toContain('Pi 5');
  });
});

describe('a board that boots', () => {
  it('reaches the login prompt, keeps the log, and tells listeners', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn('printf "[    0.0] Booting Linux\\nraspberrypi login: "\nsleep 30')),
      powerOffTimeoutMs: 300,
      stopTimeoutMs: 300,
    });
    live.push(session);
    const seen: string[] = [];
    session.onState((s) => seen.push(s.state));
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const state = session.state();
    expect(state.state).toBe('login-prompt');
    if (state.state === 'login-prompt') expect(state.host).toBe('raspberrypi');
    expect(session.lines()).toContain('[    0.0] Booting Linux');
    expect(seen).toContain('starting');
    expect(seen).toContain('booting');
    expect(seen).toContain('login-prompt');
  });

  it('carries the image warnings into the running state', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage([]), // no boot files: accepted, with a warning
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn('printf "raspberrypi login: "\nsleep 30')),
      powerOffTimeoutMs: 300,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    const state = session.state();
    expect(state.state).toBe('starting');
    if ('warnings' in state) expect(state.warnings[0]).toContain('root directory is empty');
  });
});

describe('stopping', () => {
  it('asks the guest to power off and only then reports a clean shutdown', async () => {
    const record = join(tmpDir(), 'received.txt');
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(politeGuest(record)),
      powerOffTimeoutMs: 2000,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const state = await session.stop();
    expect(state.state).toBe('exited');
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('guest');
    // The guest recorded what it was sent before it exited, which is what proves the stop did not kill it first.
    expect(readFileSync(record, 'utf8')).toBe('pi|raspberry|sudo poweroff');
  });

  it('kills a board that never reached a prompt, and says it was stopped rather than shut down', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn('printf "booting\\n"\nexec sleep 60')),
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.lines().length > 0);
    const state = await session.stop();
    expect(state.state).toBe('exited');
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('had not reached a login prompt');
  });

  it('never reports a crashed board as a clean shutdown', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn('printf "[  1.9] Kernel panic - not syncing: No working init found.\\n"\nexit 1')),
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'failed');
    const state = await session.stop();
    expect(state.state).toBe('exited');
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('already failed');
  });

  it('does not call a guest that powered down on its own a clean shutdown of our making', async () => {
    // The board exits without being asked: that is the guest going away, not a shutdown we drove.
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn('printf "raspberrypi login: "\nsleep 0.1\nexit 0')),
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'exited');
    const state = session.state();
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('without being asked');
  });

  it('takes an exit 0 after the command as the guest shutting down, without waiting for a halt marker', async () => {
    // The prompts, the command, then exit 0 and no halt line: the ordering case the review measured as a full timeout.
    const record = join(tmpDir(), 'exit0.txt');
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn(
        'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\n' +
        `printf "%s" "$cmd" > ${record}\nexit 0`,
      )),
      powerOffTimeoutMs: 1500,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const started = Date.now();
    const state = await session.stop();
    const took = Date.now() - started;
    expect(state.state).toBe('exited');
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('guest');
    expect(readFileSync(record, 'utf8')).toBe('sudo poweroff');
    // Well under the budget: the exit decided it, not the clock.
    expect(took).toBeLessThan(1000);
  });

  it('takes a non-zero exit after the command as a board that stopped, and keeps the code', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn(
        'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\nexit 7',
      )),
      powerOffTimeoutMs: 1500,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const state = await session.stop();
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('code 7');
  });

  it('reports a refused login as killed, with the guest own words', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'wrong' },
      finder: () => ready(standIn(
        'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "Login incorrect\n"\nsleep 30',
      )),
      powerOffTimeoutMs: 1500,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const state = await session.stop();
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('Login incorrect');
  });

  it('reports a guest that never halts as killed, with the timeout sentence', async () => {
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn(
        'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\nsleep 30',
      )),
      powerOffTimeoutMs: 400,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const state = await session.stop();
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('stopped instead');
  });

  it('treats a panic after the command as a stop, even when the process then exits 0', async () => {
    // The console reports `failed` and never `exited` after it, so without the crashed handover this case waits out the whole budget
    // and tells the user the board "never finished powering down" about a board that had already crashed.
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn(
        'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\n' +
        'printf "[  240.1] Kernel panic - not syncing: Attempted to kill init!\n"\nexit 0',
      )),
      powerOffTimeoutMs: 1500,
      stopTimeoutMs: 300,
    });
    live.push(session);
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const started = Date.now();
    const state = await session.stop();
    const took = Date.now() - started;
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('killed');
    expect(state.why).toContain('Kernel panic');
    expect(took).toBeLessThan(1000);
  });

  it('is idempotent, and safe before a start', async () => {
    const record = join(tmpDir(), 'received2.txt');
    const session = createBoardSession({
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(politeGuest(record)),
      powerOffTimeoutMs: 2000,
      stopTimeoutMs: 300,
    });
    live.push(session);
    expect((await session.stop()).state).toBe('idle');
    await session.start();
    await waitFor(() => session.state().state === 'login-prompt');
    const first = await session.stop();
    const second = await session.stop();
    expect(first).toEqual(second);
    expect(() => session.write('after the end')).not.toThrow();
  });
});
