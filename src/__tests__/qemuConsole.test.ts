// The serial console behind the Raspberry Pi boards (Phase 1 of docs/PLAN-RASPBERRY-PI.md). No QEMU is installed in this box, so
// every case here starts a stand-in: a real shell script in a temporary directory, spawned through the production path. The
// spawning, the reading, the prompt detection and the kill are the real ones; only the program is a stand-in.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LineBuffer, classifyLine, startBootConsole, stripAnsi, type ConsoleState } from '../simulation/qemu/console';

const dirs: string[] = [];
const live: { stop: () => Promise<ConsoleState> }[] = [];
afterEach(async () => {
  for (const c of live.splice(0)) await c.stop();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A directory holding a shell script that runs `body`. */
function standIn(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'qemu-console-'));
  dirs.push(dir);
  const file = join(dir, 'qemu-system-aarch64');
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

/** Start a console on a stand-in and remember it for cleanup. */
function start(body: string, extra: { stopTimeoutMs?: number } = {}) {
  const command = standIn(body);
  const console = startBootConsole({ command, args: ['-machine', 'raspi3b'], stopTimeoutMs: extra.stopTimeoutMs ?? 400 });
  live.push(console);
  return console;
}

/** Wait until `predicate` holds, polling for up to 5 seconds. */
async function waitFor(predicate: () => boolean, ms = 5000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('condition never held');
}

/** True when the process is really gone. */
function isGone(pid: number | undefined): boolean {
  if (!pid) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

describe('reading the stream', () => {
  it('strips colour and cursor sequences', () => {
    expect(stripAnsi('\u001B[32mok\u001B[0m \u001B[1;31mred\u001B[0m')).toBe('ok red');
    expect(stripAnsi('plain text')).toBe('plain text');
  });

  it('splits lines across chunk boundaries and keeps the unfinished tail', () => {
    const buffer = new LineBuffer();
    expect(buffer.push('Welcome to\nRaspberry')).toEqual(['Welcome to']);
    expect(buffer.pending()).toBe('Raspberry');
    expect(buffer.push(' Pi OS\n\n')).toEqual(['Raspberry Pi OS', '']);
    expect(buffer.pending()).toBe('');
  });

  it('drops carriage returns, so a progress line is one line', () => {
    const buffer = new LineBuffer();
    expect(buffer.push('[ ok ] Starting thing\r\n')).toEqual(['[ ok ] Starting thing']);
    // A carriage return inside a line is dropped, so a progress line reads as one line of text.
    expect(buffer.push('spinner\rdone\n')).toEqual(['spinnerdone']);
  });

  it('keeps only the newest lines when it is bounded', () => {
    const buffer = new LineBuffer(3);
    buffer.push('1\n2\n3\n4\n5\n');
    expect(buffer.lines()).toEqual(['3', '4', '5']);
  });
  it('keeps an escape sequence split across two reads out of the line', () => {
    const buffer = new LineBuffer();
    // The read ends in the middle of a colour sequence. Stripping each chunk on arrival would leave half of it in the text.
    expect(buffer.push('\u001B[')).toEqual([]);
    expect(buffer.push('32mok\u001B[0m\n')).toEqual(['ok']);
  });

});

describe('classifying a line', () => {
  it('recognizes the login prompt with and without the trailing space', () => {
    expect(classifyLine('raspberrypi login: ')).toEqual({ kind: 'login-prompt', host: 'raspberrypi' });
    expect(classifyLine('raspberrypi login:')).toEqual({ kind: 'login-prompt', host: 'raspberrypi' });
    expect(classifyLine('debian-3a login: ')).toEqual({ kind: 'login-prompt', host: 'debian-3a' });
  });

  it('does not mistake other mentions of a login for the prompt', () => {
    expect(classifyLine('Last login: Tue May 13 10:00:00 on tty1')).toBeNull();
    expect(classifyLine('starting login: service')).toBeNull();
    expect(classifyLine('[  OK  ] Reached target Login Prompts.')).toBeNull();
    expect(classifyLine('')).toBeNull();
  });

  it('recognizes the ways a Pi OS boot stops before a shell', () => {
    for (const line of [
      '[    2.1] Kernel panic - not syncing: VFS: Unable to mount root fs on unknown-block(179,2)',
      'Kernel panic - not syncing: No working init found.',
      'Cannot open root device "mmcblk0p2" or unknown-block(179,2)',
    ]) {
      const meaning = classifyLine(line);
      expect(meaning?.kind).toBe('failure');
      if (meaning?.kind === 'failure') expect(meaning.why).toContain('stopped before a login prompt');
    }
  });

  it('leaves ordinary boot chatter alone', () => {
    for (const line of ['[    0.000000] Booting Linux on physical CPU 0x0', '[  OK  ] Started Serial Getty on ttyAMA0.']) {
      expect(classifyLine(line)).toBeNull();
    }
  });
});

describe('starting and reading a board', () => {
  it('reaches the login prompt and keeps the boot log', async () => {
    const console = start(
      'printf "[    0.000000] Booting Linux on physical CPU 0x0\\n"\n' +
      'printf "[  OK  ] Started Serial Getty on ttyAMA0.\\n"\n' +
      'printf "\\nraspberrypi login: "\n' +
      'sleep 30',
    );
    await waitFor(() => console.state().state === 'login-prompt');
    expect(console.state()).toEqual({ state: 'login-prompt', host: 'raspberrypi' });
    expect(console.lines()).toContain('[    0.000000] Booting Linux on physical CPU 0x0');
    expect(console.lines()).toContain('[  OK  ] Started Serial Getty on ttyAMA0.');
  });

  it('finds a prompt that arrives split across two writes with no newline', async () => {
    const console = start('printf "raspberry"; sleep 0.2; printf "pi login: "; sleep 30');
    await waitFor(() => console.state().state === 'login-prompt');
    expect(console.state()).toEqual({ state: 'login-prompt', host: 'raspberrypi' });
  });

  it('reports a panic as a failure, never as a prompt', async () => {
    const console = start(
      'printf "[    1.9] Kernel panic - not syncing: VFS: Unable to mount root fs on unknown-block(179,2)\\n"\nsleep 30',
    );
    await waitFor(() => console.state().state === 'failed');
    const state = console.state();
    expect(state.state).toBe('failed');
    if (state.state === 'failed') expect(state.why).toContain('Unable to mount root fs');
    expect(console.lines().some((l) => l.includes('login:'))).toBe(false);
  });

  it('reports an exit before a prompt as exited, with the code', async () => {
    const console = start('printf "QEMU: terminating on signal 15\\n"\nexit 3');
    const state = await console.done;
    expect(state).toEqual({ state: 'exited', code: 3, signal: null });
    // The additive claim, held rather than read: toEqual ignores an undefined key, so a board that never printed a prompt has to
    // produce exactly the old object, with no extra field at all.
    expect(Object.keys(state)).toEqual(['state', 'code', 'signal']);
  });

  it('reports a program that cannot be started instead of throwing', async () => {
    const console = startBootConsole({ command: '/nonexistent/qemu-system-aarch64', args: [] });
    live.push(console);
    const state = await console.done;
    expect(state.state).toBe('failed');
    if (state.state === 'failed') expect(state.why).toContain('could not be started');
    expect(await console.stop()).toBe(state);
  });

  it('notifies line and state listeners, and stops notifying after unsubscribe', async () => {
    const console = start('printf "one\\ntwo\\n"\nsleep 30');
    const lines: string[] = [];
    const states: string[] = [];
    const offLine = console.onLine((line) => lines.push(line));
    console.onState((state) => states.push(state.state));
    await waitFor(() => lines.length >= 2);
    offLine();
    await console.stop();
    expect(lines.slice(0, 2)).toEqual(['one', 'two']);
    expect(states).toContain('booting');
    expect(states).toContain('exited');
  });
  it('decodes a character split across two reads', async () => {
    // The first read holds one byte of a two-byte character. Decoding each chunk on its own turns both halves into U+FFFD.
    const console = start("printf '\\303'; sleep 0.3; printf '\\251 cafe\\n'; sleep 30");
    await waitFor(() => console.lines().length > 0);
    expect(console.lines()[0]).toBe('\u00E9 cafe');
    expect(console.lines().join('')).not.toContain('\uFFFD');
  });

  it('keeps the prompt on a board that reached it and then exited', async () => {
    const console = start('printf "raspberrypi login: "\nsleep 0.3\nexit 0');
    const state = await console.done;
    // The prompt is what tells a panel the board booted; an exited state that dropped it would read as "never booted".
    expect(state).toEqual({ state: 'exited', code: 0, signal: null, prompt: { host: 'raspberrypi' } });
  });

  it('keeps the prompt on a board that reached it and then failed', async () => {
    const console = start(
      'printf "raspberrypi login: "\nsleep 0.3\n' +
      'printf "[    2.1] Kernel panic - not syncing: Attempted to kill init!\n"\nsleep 60',
    );
    await waitFor(() => console.state().state === 'failed');
    expect(console.state()).toEqual(expect.objectContaining({ state: 'failed', prompt: { host: 'raspberrypi' } }));
  });

});

describe('stopping', () => {
  it('kills a running board and leaves no process behind', async () => {
    const console = start('printf "booting\\n"\nexec sleep 60');
    await waitFor(() => console.lines().length > 0);
    const pid = console.pid();
    expect(isGone(pid)).toBe(false);
    const state = await console.stop();
    expect(state.state).toBe('exited');
    expect(console.state().state).toBe('exited');
    await waitFor(() => isGone(pid), 2000);
    expect(isGone(pid)).toBe(true);
  });

  it('escalates to SIGKILL when the board ignores SIGTERM', async () => {
    const console = start('trap "" TERM\nprintf "stubborn\\n"\nsleep 60', { stopTimeoutMs: 150 });
    await waitFor(() => console.lines().length > 0);
    const started = Date.now();
    const state = await console.stop();
    expect(state.state).toBe('exited');
    // It had to wait out the grace period, so the kill was the escalated one.
    expect(Date.now() - started).toBeGreaterThanOrEqual(140);
  });

  it('is idempotent and safe after the board already exited', async () => {
    const console = start('exit 0');
    await console.done;
    const first = await console.stop();
    const second = await console.stop();
    expect(first).toEqual(second);
    expect(first.state).toBe('exited');
  });

  it('stops the process of a board that already failed, and keeps the failure as the last word', async () => {
    const console = start('printf "Kernel panic - not syncing: No working init found.\\n"\nsleep 60');
    await waitFor(() => console.state().state === 'failed');
    const pid = console.pid();
    expect(isGone(pid)).toBe(false);
    const state = await console.stop();
    // The process is gone, but what the user needs to read is still the panic, not "exited".
    expect(state.state).toBe('failed');
    await waitFor(() => isGone(pid), 2000);
    expect(isGone(pid)).toBe(true);
  });
});

describe('typing at the guest', () => {
  it('types a line at the guest through the console pipe', async () => {
    // The stand-in reads one line from its standard input and echoes it. With stdin ignored nothing can be typed at a getty.
    const console = start('read line; printf "got:%s\\n" "$line"; sleep 30');
    console.write('hello');
    await waitFor(() => console.lines().includes('got:hello'));
    expect(console.lines()).toContain('got:hello');
  });

  it('adds the newline a getty needs, so the caller does not have to', async () => {
    const console = start('read line; printf "len:%s\\n" "${#line}"; sleep 30');
    console.write('abc');
    await waitFor(() => console.lines().includes('len:3'));
    expect(console.lines()).toContain('len:3');
  });

  it('absorbs a closed pipe instead of raising an uncaught error', async () => {
    // The stand-in closes its own stdin and stays alive, so the write lands on a pipe with no reader. Without an error handler on the
    // stream Node raises EPIPE as an uncaught exception, which no toThrow assertion on the synchronous call can see.
    const console = start('exec 0<&-; sleep 0.6');
    const seen: unknown[] = [];
    const onUncaught = (e: unknown) => { seen.push(e); };
    process.on('uncaughtException', onUncaught);
    try {
      await new Promise((r) => setTimeout(r, 100));
      console.write('hello');
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      process.off('uncaughtException', onUncaught);
    }
    expect(seen).toEqual([]);
    expect(console.state().state).not.toBe('failed');
  });

  it('writes nothing, and raises nothing, after the board has exited', async () => {
    const console = start('exit 0');
    await console.done;
    const seen: unknown[] = [];
    const onUncaught = (e: unknown) => { seen.push(e); };
    process.on('uncaughtException', onUncaught);
    try {
      console.write('too late');
      await new Promise((r) => setTimeout(r, 100));
    } finally {
      process.off('uncaughtException', onUncaught);
    }
    expect(seen).toEqual([]);
  });
});

describe('the done promise', () => {
  it('resolves on a failed board that is still running, and leaves the process to stop()', async () => {
    const console = start(
      'printf "[    1.9] Kernel panic - not syncing: VFS: Unable to mount root fs on unknown-block(179,2)\n"\nsleep 60',
    );
    // A promise that never settles can only show up as a hang. Racing it against a short timer makes the failure name the
    // contract ("done did not settle") instead of arriving as a test timeout that a slow machine could also produce.
    const timer = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1000));
    const winner = await Promise.race<ConsoleState | 'timeout'>([console.done, timer]);
    if (winner === 'timeout') throw new Error('done did not settle within 1s: a failed board must resolve it');
    const state = winner;
    expect(state.state).toBe('failed');
    if (state.state === 'failed') expect(state.why).toContain('Unable to mount root fs');
    // What done promises: the console is over, not that the process is gone. A panic does not always exit QEMU, and a done that
    // waited for the process would then never resolve for a console nobody stops.
    expect(isGone(console.pid())).toBe(false);
    const stopped = await console.stop();
    expect(stopped.state).toBe('failed');
    await waitFor(() => isGone(console.pid()), 2000);
    expect(isGone(console.pid())).toBe(true);
  });
});
