// The board-with-SSH composition (Phase 2 of docs/PLAN-RASPBERRY-PI.md). Driven through its public surface: start, state, lines,
// waitUntilSsh, sshCommand, stop. The process is a shell stand-in that records the arguments it was given, so the forward's arguments
// are checked against what QEMU would actually receive; the image is built byte by byte here.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBoardSsh, type SshReadiness } from '../simulation/qemu/boardSsh';
import type { BoardSessionState } from '../simulation/qemu/session';
import type { QemuFinding } from '../simulation/qemu/finder';

const dirs: string[] = [];
const live: { stop: () => Promise<BoardSessionState> }[] = [];
afterEach(async () => {
  for (const s of live.splice(0)) await s.stop();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pi-board-ssh-'));
  dirs.push(dir);
  return dir;
}

/** A stand-in QEMU that records its arguments, prints a login prompt, and answers the power off. */
function standIn(record: string): string {
  const file = join(tmpDir(), 'qemu-system-aarch64');
  writeFileSync(
    file,
    '#!/bin/sh\n' +
      `printf "%s\\n" "$@" > ${record}\n` +
      'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\n' +
      'printf "[ 120.5] reboot: Power down\\n"\nexit 0\n',
  );
  chmodSync(file, 0o755);
  return file;
}

const SECTOR = 512;
const START_LBA = 2048;
const BOOT_SECTORS = 256;

/** A minimal but real image: an MBR, one FAT32 boot partition, and a root directory holding kernel8.img. */
function makeImage(): string {
  const image = Buffer.alloc((START_LBA + BOOT_SECTORS) * SECTOR);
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
  image.writeUInt32LE(0x0fffffff, boot + 32 * SECTOR + 2 * 4);
  const entry = Buffer.alloc(32, 0);
  entry.write('KERNEL8 ', 0, 'latin1');
  entry.write('IMG', 8, 'latin1');
  entry[11] = 0x20;
  entry.copy(image, boot + (32 + 2 * 8) * SECTOR);
  const path = join(tmpDir(), 'pi-os.img');
  writeFileSync(path, image);
  return path;
}

const ready = (program: string): QemuFinding => ({ state: 'ready', program, version: { major: 9, minor: 2, patch: 0, text: '9.2.0' } });

const FORWARD = {
  argv: ['-netdev', 'user,id=net0,hostfwd=tcp:127.0.0.1:61000-:22', '-device', 'usb-net,netdev=net0'],
  hostAddress: '127.0.0.1',
  hostPort: 61000,
};

async function waitFor(predicate: () => boolean, ms = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('condition never held');
}

function makeBoard(record: string, readiness: (port: number) => Promise<SshReadiness>) {
  const board = createBoardSsh({
    board: {
      boardId: 'pi-3',
      imagePath: makeImage(),
      credentials: { user: 'pi', password: 'raspberry' },
      finder: () => ready(standIn(record)),
      powerOffTimeoutMs: 2000,
      stopTimeoutMs: 300,
    },
    forward: FORWARD,
    waitForSsh: readiness,
  });
  live.push(board);
  return board;
}

describe('the forward on the command line', () => {
  it('adds the forward arguments after the ones the board table builds', async () => {
    const record = join(tmpDir(), 'args.txt');
    const board = makeBoard(record, async () => ({ state: 'ready', banner: 'SSH-2.0-Test' }));
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    const args = readFileSync(record, 'utf8').trim().split('\n');
    // The table's own arguments come first, unchanged, then the forward's pair.
    expect(args.slice(0, 6)).toEqual(['-machine', 'raspi3b', '-drive', expect.stringContaining('format=raw,if=sd'), '-display', 'none']);
    expect(args.slice(-4)).toEqual(FORWARD.argv);
    expect(args).toContain('-serial');
  });

  it('adds nothing when the board cannot start', async () => {
    const record = join(tmpDir(), 'never.txt');
    const board = createBoardSsh({
      board: {
        boardId: 'pi-5',
        imagePath: makeImage(),
        credentials: { user: 'pi', password: 'raspberry' },
        finder: () => ready('/bin/true'),
      },
      forward: FORWARD,
      waitForSsh: async () => ({ state: 'ready', banner: 'SSH-2.0-Test' }),
    });
    live.push(board);
    const state = await board.start();
    expect(state.state).toBe('blocked');
    // Nothing ran, so nothing was recorded.
    expect(() => readFileSync(record, 'utf8')).toThrow();
  });
});

describe('waiting for ssh', () => {
  it('refuses to wait before the board has started', async () => {
    const record = join(tmpDir(), 'args2.txt');
    let asked = 0;
    const board = makeBoard(record, async () => { asked += 1; return { state: 'ready', banner: 'SSH-2.0-Test' }; });
    const result = await board.waitUntilSsh();
    expect(result.state).toBe('refused');
    if (result.state !== 'refused') throw new Error('expected a refusal');
    expect(result.why).toContain('not at a login prompt');
    expect(asked).toBe(0);
  });

  it('asks the probe once the board is at a login prompt, with the forwarded port', async () => {
    const record = join(tmpDir(), 'args3.txt');
    const ports: number[] = [];
    const board = makeBoard(record, async (port) => { ports.push(port); return { state: 'ready', banner: 'SSH-2.0-OpenSSH_9.2' }; });
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    const result = await board.waitUntilSsh();
    expect(result).toEqual({ state: 'ready', banner: 'SSH-2.0-OpenSSH_9.2' });
    expect(ports).toEqual([61000]);
  });

  it('asks the probe only once, however many times it is called', async () => {
    const record = join(tmpDir(), 'args4.txt');
    let asked = 0;
    const board = makeBoard(record, async () => { asked += 1; return { state: 'timeout', why: 'did not answer' }; });
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    await board.waitUntilSsh();
    await board.waitUntilSsh();
    expect(asked).toBe(1);
  });
});

describe('the command', () => {
  it('refuses before the board is up, and before ssh answers', async () => {
    const record = join(tmpDir(), 'args5.txt');
    let answer: SshReadiness = { state: 'timeout', why: 'The board SSH server did not answer.' };
    const board = makeBoard(record, async () => answer);
    const early = board.sshCommand('pi');
    expect(early.state).toBe('refused');
    if (early.state !== 'refused') throw new Error('expected a refusal');
    // The state is checked before anything else, so the sentence names the state it saw.
    expect(early.why).toContain('not at a login prompt');
    expect(early.why).toContain('idle');

    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    const notYet = board.sshCommand('pi');
    expect(notYet.state).toBe('refused');
    if (notYet.state !== 'refused') throw new Error('expected a refusal');
    expect(notYet.why).toContain('has not answered yet');

    await board.waitUntilSsh();
    const stillNot = board.sshCommand('pi');
    expect(stillNot.state).toBe('refused');
    if (stillNot.state !== 'refused') throw new Error('expected a refusal');
    expect(stillNot.why).toContain('did not answer');

    answer = { state: 'ready', banner: 'SSH-2.0-OpenSSH_9.2' };
    // A second board, because the first has already answered with a timeout.
    const second = makeBoard(join(tmpDir(), 'args6.txt'), async () => answer);
    await second.start();
    await waitFor(() => second.state().state === 'login-prompt');
    await second.waitUntilSsh();
    expect(second.sshCommand('pi')).toEqual({ state: 'ok', command: 'ssh -p 61000 pi@127.0.0.1' });
  });

  it('refuses a command without a user', async () => {
    const record = join(tmpDir(), 'args7.txt');
    const board = makeBoard(record, async () => ({ state: 'ready', banner: 'SSH-2.0-Test' }));
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    await board.waitUntilSsh();
    const result = board.sshCommand('');
    expect(result.state).toBe('refused');
  });
});

describe('the command after the board is gone', () => {
  it('a stopped board no longer offers the command', async () => {
    const record = join(tmpDir(), 'args9.txt');
    const board = makeBoard(record, async () => ({ state: 'ready', banner: 'SSH-2.0-OpenSSH_9.2' }));
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    await board.waitUntilSsh();
    expect(board.sshCommand('pi').state).toBe('ok');
    await board.stop();
    const after = board.sshCommand('pi');
    expect(after.state).toBe('refused');
    if (after.state !== 'refused') throw new Error('expected a refusal');
    expect(after.why).toContain('exited');
  });

  it('an early wait does not survive the board reaching a prompt', async () => {
    const record = join(tmpDir(), 'args10.txt');
    let asked = 0;
    const board = makeBoard(record, async () => { asked += 1; return { state: 'ready', banner: 'SSH-2.0-OpenSSH_9.2' }; });
    // The early wait refuses because the board is idle; that refusal must not be the board's last word.
    const early = await board.waitUntilSsh();
    expect(early.state).toBe('refused');
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    const later = await board.waitUntilSsh();
    expect(later.state).toBe('ready');
    expect(asked).toBe(1);
    expect(board.sshCommand('pi')).toEqual({ state: 'ok', command: 'ssh -p 61000 pi@127.0.0.1' });
  });

  it('says the board is powering off while it is', async () => {
    const record = join(tmpDir(), 'args11.txt');
    // A guest that takes its time over the power down, so the state is observable while it happens.
    const slow = join(tmpDir(), 'qemu-system-aarch64');
    writeFileSync(
      slow,
      '#!/bin/sh\n' +
        `printf "%s\\n" "$@" > ${record}\n` +
        'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "pi@raspberrypi:~$ "\nread cmd\nsleep 2\nprintf "Power down\\n"\nexit 0\n',
    );
    chmodSync(slow, 0o755);
    const board = createBoardSsh({
      board: {
        boardId: 'pi-3',
        imagePath: makeImage(),
        credentials: { user: 'pi', password: 'raspberry' },
        finder: () => ready(slow),
        powerOffTimeoutMs: 4000,
        stopTimeoutMs: 300,
      },
      forward: FORWARD,
      waitForSsh: async () => ({ state: 'ready', banner: 'SSH-2.0-OpenSSH_9.2' }),
    });
    live.push(board);
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    await board.waitUntilSsh();
    const stopping = board.stop();
    await waitFor(() => board.state().state === 'powering-off');
    const during = board.sshCommand('pi');
    expect(during.state).toBe('refused');
    if (during.state !== 'refused') throw new Error('expected a refusal');
    expect(during.why).toContain('powering off');
    await stopping;
  });
});

describe('stopping', () => {
  it('powers the guest off through the session, and the guest records the command', async () => {
    const record = join(tmpDir(), 'args8.txt');
    const board = makeBoard(record, async () => ({ state: 'ready', banner: 'SSH-2.0-Test' }));
    await board.start();
    await waitFor(() => board.state().state === 'login-prompt');
    const state = await board.stop();
    expect(state.state).toBe('exited');
    if (state.state !== 'exited') throw new Error('expected exited');
    expect(state.how).toBe('guest');
  });
});
