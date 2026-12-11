// The serial console of a QEMU Raspberry Pi: start the process, read its output, notice the login prompt, shut it down cleanly.
// Phase 1 of docs/PLAN-RASPBERRY-PI.md ("boot raspi3b, see the boot log and a login prompt in a terminal panel, power off
// cleanly"), minus the panel: this file owns the process and the reading, not any drawing.
//
// It runs on the Node side of the app, where server/idfBuild.mjs already spawns. Nothing here is imported by a component.
//
// Two rules the rest of this file follows, because both are easy to get wrong in a console:
//   - A login prompt arrives with no newline after it ("raspberrypi login: "), so the prompt is looked for in the unfinished
//     tail of the stream as well as in complete lines. A reader that only looks at complete lines waits forever.
//   - The child is spawned detached on POSIX so a stop can signal the whole process group. QEMU spawns no children today, but a
//     stop that leaves a process holding the serial port is exactly the failure this phase must not ship.

import { spawn, type ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

export type ConsoleState =
  /** Spawned, nothing read yet. */
  | { state: 'starting' }
  /** Output is arriving and no prompt or failure has been seen. */
  | { state: 'booting' }
  /** A login prompt was read. `host` is the name printed before "login:". */
  | { state: 'login-prompt'; host: string }
  /** The guest or the program reported a failure. The console is over; the reason is in the user's words. `prompt` is set
   * when a login prompt was read before the failure, so a panel can say the board reached the prompt and then failed. */
  | { state: 'failed'; why: string; prompt?: { host: string } }
  /** The process is gone. Terminal: nothing is read after this. `prompt` is set when a login prompt was read before the
   * exit, which is the difference between "the board booted and then stopped" and "the board never booted". */
  | { state: 'exited'; code: number | null; signal: NodeJS.Signals | null; prompt?: { host: string } };

/** Remove ANSI escape sequences (colour, cursor movement) so a line is text a panel can show and a test can compare. */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001B\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\u001B\][^\u0007]*\u0007/g, '');
}

/** What one line of console output means, if anything. */
export type LineMeaning =
  | { kind: 'login-prompt'; host: string }
  | { kind: 'failure'; why: string }
  | null;

/** The markers a Raspberry Pi OS boot prints when it cannot get to a shell. Kept short and literal on purpose: a broad match
 * would turn ordinary kernel chatter into a failure notice. */
const FAILURE_MARKERS = [
  'Kernel panic',
  'not syncing:',
  'No working init found',
  'Unable to mount root fs',
  'Cannot open root device',
];

/** The login prompt, as `getty` prints it: the host name, a space, "login:", and a trailing space, with no newline after it.
 * "Last login: ..." and a line that merely mentions "login:" do not match, because the host has to be the whole line. */
const LOGIN_RE = /^([A-Za-z0-9][A-Za-z0-9._-]*) login: ?$/;

/**
 * Read one line (or the unfinished tail of the stream) and say what it means. The prompt is matched against the tail, so a line
 * is classified whether or not a newline has arrived after it.
 */
export function classifyLine(line: string): LineMeaning {
  const text = stripAnsi(line).replace(/\r/g, '').trimEnd();
  const login = LOGIN_RE.exec(text);
  if (login) return { kind: 'login-prompt', host: login[1] };
  for (const marker of FAILURE_MARKERS) {
    // No claim about where in the boot this happened: the same classifier sees a panic before a prompt and one after it, and a
    // sentence that says "before a login prompt" is wrong for the second, which is the one a power off can produce.
    if (text.includes(marker)) return { kind: 'failure', why: `The board stopped: ${text.trim()}` };
  }
  return null;
}

/**
 * Turns a byte stream into lines. Complete lines are returned from `push`; the unfinished tail is kept and is available from
 * `pending`, because the login prompt lives there. The buffer is bounded: the oldest lines are dropped, so a board that boots
 * for an hour cannot grow this without limit.
 */
export class LineBuffer {
  private partial = '';
  private kept: string[] = [];
  constructor(private readonly maxLines = 2000) {}

  /** Feed a chunk; returns the lines it completed. Carriage returns are dropped and ANSI sequences removed. The sequences
   * are stripped after the lines are cut, not before, because a read can end in the middle of one: stripping each chunk on
   * arrival leaves half an escape sequence in the text when the other half arrives in the next read. */
  push(chunk: string): string[] {
    this.partial += chunk;
    const lines: string[] = [];
    for (;;) {
      const nl = this.partial.indexOf('\n');
      if (nl === -1) break;
      lines.push(stripAnsi(this.partial.slice(0, nl).replace(/\r/g, '')));
      this.partial = this.partial.slice(nl + 1);
    }
    for (const line of lines) {
      this.kept.push(line);
      if (this.kept.length > this.maxLines) this.kept.splice(0, this.kept.length - this.maxLines);
    }
    return lines;
  }

  /** The text since the last newline: where a login prompt appears before anything else follows it. */
  pending(): string {
    return stripAnsi(this.partial.replace(/\r/g, ''));
  }

  /** Every line kept, oldest first. */
  lines(): string[] {
    return [...this.kept];
  }
}

export interface BootConsoleOptions {
  /** The QEMU program, from the finder (`planBoot` in boards.ts supplies it). */
  command: string;
  /** The arguments from `planBoot`. */
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** How many lines to keep. */
  maxLines?: number;
  /** How long a stop waits after SIGTERM before it kills the process group. */
  stopTimeoutMs?: number;
  /** How long to wait for the process to exit at all after SIGKILL. */
  hardStopTimeoutMs?: number;
  /** Injected for tests; defaults to node:child_process spawn. */
  spawnFn?: typeof spawn;
  /** The platform whose kill rules apply; defaults to process.platform. */
  platform?: NodeJS.Platform;
}

export interface BootConsole {
  /** The state right now. */
  state(): ConsoleState;
  /** The process id, once it is running: what a stop has to be able to prove is gone. */
  pid(): number | undefined;
  /** The lines kept so far. */
  lines(): string[];
  /** Called for each completed line, with what it meant. Returns an unsubscribe function. */
  onLine(listener: (line: string, meaning: LineMeaning) => void): () => void;
  /** Called with the text exactly as it arrived, before it is split into lines. A login prompt has no newline after it, so it
   * never reaches `onLine`; anything that types at the guest needs the raw stream to see it. */
  onRaw(listener: (text: string) => void): () => void;
  /** Called on each state change. Returns an unsubscribe function. */
  onState(listener: (state: ConsoleState) => void): () => void;
  /** Type a line at the guest. A newline is appended when the line has none, because a getty reads lines. Writing to a console
   * whose process is gone does nothing, and a pipe that closes under a write is absorbed by the console's own error handler, so
   * this does not throw and does not raise an unhandled error asynchronously. */
  write(line: string): void;
  /** Stop the machine: SIGTERM to the process group, then SIGKILL if it is still there. Idempotent. */
  stop(): Promise<ConsoleState>;
  /** Resolves when the console reaches a terminal state, `failed` or `exited`. It does not wait for the process to be gone:
   * a failed board can still be running (a panic does not always exit QEMU), and a console nobody stops would then leave
   * `done` pending forever. Call `stop()` when the process itself has to be gone. */
  done: Promise<ConsoleState>;
}

/**
 * Start a board and read its serial output. The returned console is the only handle: it reports state, hands out lines and
 * stops the process. It never throws for a program that cannot be started; that becomes a `failed` state with the reason,
 * because a missing QEMU must reach the user as a sentence, not as an exception.
 */
export function startBootConsole(options: BootConsoleOptions): BootConsole {
  const platform = options.platform ?? process.platform;
  const stopTimeoutMs = options.stopTimeoutMs ?? 3000;
  const hardStopTimeoutMs = options.hardStopTimeoutMs ?? 2000;
  const buffer = new LineBuffer(options.maxLines ?? 2000);
  const spawnFn = options.spawnFn ?? spawn;

  let current: ConsoleState = { state: 'starting' };
  let sawLoginPrompt = false;
  let lastPrompt: { host: string } | undefined;
  let stopping: Promise<ConsoleState> | undefined;
  const lineListeners = new Set<(line: string, meaning: LineMeaning) => void>();
  const rawListeners = new Set<(text: string) => void>();
  const stateListeners = new Set<(state: ConsoleState) => void>();
  let resolveDone: (state: ConsoleState) => void = () => {};
  const done = new Promise<ConsoleState>((resolve) => { resolveDone = resolve; });
  let settled = false;

  // A terminal state keeps the prompt that was read before it: "reached the login prompt, then the board exited" is the
  // most useful thing a panel can say, and a state that silently dropped it would be a half-truth. Set once, never cleared.
  const withPrompt = (next: ConsoleState): ConsoleState =>
    lastPrompt !== undefined && (next.state === 'failed' || next.state === 'exited')
      ? { ...next, prompt: lastPrompt }
      : next;

  const setState = (next: ConsoleState) => {
    next = withPrompt(next);
    current = next;
    for (const listener of stateListeners) listener(next);
    if (next.state === 'exited' || next.state === 'failed') {
      if (!settled) {
        settled = true;
        resolveDone(next);
      }
    }
  };

  const emitLines = (lines: string[]) => {
    for (const line of lines) {
      const meaning = classifyLine(line);
      for (const listener of lineListeners) listener(line, meaning);
      applyMeaning(meaning);
    }
    // The prompt has no newline after it: look at the unfinished tail too, but only while the console is still live.
    if (current.state === 'booting' || current.state === 'starting') applyMeaning(classifyLine(buffer.pending()));
  };

  const applyMeaning = (meaning: LineMeaning) => {
    if (!meaning) return;
    if (meaning.kind === 'login-prompt') {
      if (sawLoginPrompt || current.state === 'exited' || current.state === 'failed') return;
      sawLoginPrompt = true;
      lastPrompt = { host: meaning.host };
      setState({ state: 'login-prompt', host: meaning.host });
      return;
    }
    if (current.state === 'failed' || current.state === 'exited') return;
    setState({ state: 'failed', why: meaning.why });
  };

  if (!options.command) {
    setState({ state: 'failed', why: 'No QEMU program was given, so no board can be started.' });
    return {
      state: () => current,
      pid: () => undefined,
      lines: () => buffer.lines(),
      onLine: (listener) => { lineListeners.add(listener); return () => lineListeners.delete(listener); },
      onRaw: (listener) => { rawListeners.add(listener); return () => rawListeners.delete(listener); },
      onState: (listener) => { stateListeners.add(listener); return () => stateListeners.delete(listener); },
      write: () => {},
      stop: async () => current,
      done,
    };
  }

  let child: ChildProcess;
  try {
    child = spawnFn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      detached: platform !== 'win32',
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    setState({ state: 'failed', why: `The board could not be started: ${e instanceof Error ? e.message : String(e)}` });
    return {
      state: () => current,
      pid: () => undefined,
      lines: () => buffer.lines(),
      onLine: (listener) => { lineListeners.add(listener); return () => lineListeners.delete(listener); },
      onRaw: (listener) => { rawListeners.add(listener); return () => rawListeners.delete(listener); },
      onState: (listener) => { stateListeners.add(listener); return () => stateListeners.delete(listener); },
      write: () => {},
      stop: async () => current,
      done,
    };
  }

  // A read can end in the middle of a multi-byte character. Decoding each chunk on its own would turn both halves into
  // U+FFFD, which is what an Arabic or accented line from the guest would come back as, so one decoder carries the partial
  // bytes over to the next read.
  const decoder = new StringDecoder('utf8');
  const read = (chunk: Buffer | string) => {
    const text = typeof chunk === 'string' ? chunk : decoder.write(chunk);
    for (const listener of rawListeners) listener(text);
    const lines = buffer.push(text);
    if (current.state === 'starting' && lines.length > 0) setState({ state: 'booting' });
    emitLines(lines);
  };
  child.stdout?.on('data', read);
  child.stderr?.on('data', read);
  // A closed pipe is expected when the guest goes down: a child can close its own stdin, or exit with a write still queued, and
  // Node then emits EPIPE on the stream rather than returning it from write(). With no listener that is an uncaught exception out
  // of a console that has already told the user the board stopped, so the error is absorbed here, where the stream is created.
  child.stdin?.on('error', () => {});

  child.on('error', (e) => {
    if (current.state === 'failed' || current.state === 'exited') return;
    setState({ state: 'failed', why: `The board could not be started: ${e.message}` });
  });
  child.on('exit', (code, signal) => {
    if (current.state === 'failed') {
      setState({ state: 'failed', why: (current as { why: string }).why });
      return;
    }
    setState({ state: 'exited', code, signal });
  });

  const killGroup = (signal: NodeJS.Signals) => {
    const pid = child.pid;
    if (!pid) return;
    try {
      if (platform === 'win32') {
        spawnFn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        process.kill(-pid, signal);
      }
    } catch {
      try {
        child.kill(signal);
      } catch {
        /* already gone */
      }
    }
  };

  const waitForExit = (ms: number): Promise<boolean> =>
    new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve(true);
      const timer = setTimeout(() => { child.off('exit', onExit); resolve(false); }, ms);
      const onExit = () => { clearTimeout(timer); resolve(true); };
      child.once('exit', onExit);
    });

  // A getty reads whole lines, so the newline is part of the contract rather than the caller's job. A board that has exited has no
  // stdin to write to, and a caller typing at a dead console should get nothing rather than an exception.
  const write = (line: string): void => {
    const stdin = child.stdin;
    if (!stdin || stdin.destroyed || child.exitCode !== null) return;
    stdin.write(line.endsWith('\n') ? line : `${line}\n`);
  };

  const stop = (): Promise<ConsoleState> => {
    stopping ??= (async () => {
      // A failed board can still be a live process (a panic does not always exit QEMU), so the check is the process, not the state.
      if (child.exitCode !== null || child.signalCode !== null) return current;
      killGroup('SIGTERM');
      if (await waitForExit(stopTimeoutMs)) return current;
      killGroup('SIGKILL');
      await waitForExit(hardStopTimeoutMs);
      return current;
    })();
    return stopping;
  };

  return {
    state: () => current,
    pid: () => child.pid,
    lines: () => buffer.lines(),
    onLine: (listener) => { lineListeners.add(listener); return () => lineListeners.delete(listener); },
    onRaw: (listener) => { rawListeners.add(listener); return () => rawListeners.delete(listener); },
    onState: (listener) => { stateListeners.add(listener); return () => stateListeners.delete(listener); },
    write,
    stop,
    done,
  };
}
