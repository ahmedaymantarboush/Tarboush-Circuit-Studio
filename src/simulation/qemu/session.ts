// One Raspberry Pi board, from "is QEMU here" to "the guest is off". The composition of the five pieces that were built separately:
// the finder (where QEMU is), the image check (will this file boot), the board table (which machine and which argv), the console
// (the process and its serial line) and the power off (asking the guest to stop before anything is killed).
//
// It is the middle the app calls, and it is deliberately one object with one state: a caller starts it, reads lines, types at the
// guest, and stops it. Nothing here is imported by a component, and nothing here touches a panel or a route.
//
// Two behaviours are the reason this file exists rather than the caller gluing the pieces together:
//   - a stop asks the guest to power off when the board is sitting at a login prompt, and only kills when the guest will not. A
//     stop that kills first loses whatever the guest had not written to the image yet. A board that has not reached a prompt is
//     stopped rather than shut down, and the state says so.
//   - a board that crashed is never reported as a clean shutdown. "Clean" means the guest said it halted or exited after the
//     poweroff command was typed; a panic, an early exit, a refused login and a silent console all end as `killed`, with the
//     reason kept.
//
// The finder and the spawn are injectable so the tests can drive this without QEMU and without a real image.

import type { spawn } from 'node:child_process';
import { findQemu, describeFinding, type QemuFinding, type QemuSearch } from './finder';
import { inspectPiImage, describeImageVerdict } from './image';
import { planBoot, describePlan } from './boards';
import { startBootConsole, type BootConsole, type ConsoleState } from './console';
import { powerOffGuest, describePowerOff } from './poweroff';

export type BoardSessionState =
  /** Nothing has been started. */
  | { state: 'idle' }
  /** Something needed for a boot is missing or unusable. No process was started. The sentence is in `why`. */
  | { state: 'blocked'; why: string }
  | { state: 'starting' }
  /** Output is arriving. `warnings` are what the image check said about the image without refusing it. */
  | { state: 'booting'; warnings: string[] }
  | { state: 'login-prompt'; host: string; warnings: string[] }
  /** The guest or the program reported a failure. */
  | { state: 'failed'; why: string; warnings: string[] }
  /** The guest is being asked to power off. */
  | { state: 'powering-off' }
  /** The process is gone. `how` says whether the guest shut itself down or was killed, and `why` says why when it was killed. */
  | { state: 'exited'; how: 'guest' | 'killed'; why?: string; warnings: string[] };

export interface BoardSessionOptions {
  /** A board id from the table in boards.ts, e.g. 'pi-3'. */
  boardId: string;
  /** The Raspberry Pi OS image the user picked. */
  imagePath: string;
  /** The QEMU path the user set, if any: passed to the finder, which prefers it over PATH. */
  userPath?: string;
  /** The login the power off types at the guest. */
  credentials: { user: string; password: string };
  /** How long the guest gets to power itself off before the process is killed. */
  powerOffTimeoutMs?: number;
  /** How long the console waits after SIGTERM before SIGKILL. */
  stopTimeoutMs?: number;
  /** Arguments appended after the ones the board table builds, for capabilities the table does not own: the SSH forward's
   * `-netdev`/`-device` pair, for instance. They are only used once the board is ready to start, so a blocked start adds nothing. */
  extraArgv?: string[];
  /** Injected for tests: the finder, and the process spawner the console uses. */
  finder?: (search: QemuSearch) => QemuFinding;
  spawnFn?: typeof spawn;
}

export interface BoardSession {
  /** Check the pieces and start the board. Idempotent: a second call returns the state as it is. Never throws. */
  start(): Promise<BoardSessionState>;
  /** The state right now. */
  state(): BoardSessionState;
  /** The serial output kept so far, oldest first. Empty before a start. */
  lines(): string[];
  /** Type a line at the guest. Does nothing before a start and after the process is gone. Never throws. */
  write(line: string): void;
  /** Ask the guest to power off, then make sure the process is gone. Idempotent. Never throws. */
  stop(): Promise<BoardSessionState>;
  /** Called on each state change. Returns an unsubscribe function. */
  onState(listener: (state: BoardSessionState) => void): () => void;
  /** Called for each line of serial output. Returns an unsubscribe function. */
  onLine(listener: (line: string) => void): () => void;
  /** The process id, once the board is running. */
  pid(): number | undefined;
}

/**
 * Build a board session. Nothing is started until `start()` is called; a session that is never started never spawns anything.
 */
export function createBoardSession(options: BoardSessionOptions): BoardSession {
  const finder = options.finder ?? findQemu;
  const listeners = new Set<(state: BoardSessionState) => void>();
  const lineListeners = new Set<(line: string) => void>();
  let current: BoardSessionState = { state: 'idle' };
  let warnings: string[] = [];
  let console: BootConsole | undefined;
  let started: Promise<BoardSessionState> | undefined;
  let stopping: Promise<BoardSessionState> | undefined;
  /** Set only when the guest itself powered down. It is what makes `how: 'guest'` true, and nothing else can set it. */
  let poweredOffByGuest = false;

  const setState = (next: BoardSessionState) => {
    current = next;
    for (const listener of listeners) listener(next);
  };

  /** Map the console's state onto the session's, keeping the image warnings. */
  const fromConsole = (state: ConsoleState): BoardSessionState => {
    switch (state.state) {
      case 'starting':
        return { state: 'starting' };
      case 'booting':
        return { state: 'booting', warnings };
      case 'login-prompt':
        return { state: 'login-prompt', host: state.host, warnings };
      case 'failed':
        return { state: 'failed', why: state.why, warnings };
      case 'exited':
        // An exit during a stop is handled by stop() itself; an exit on its own is the board going away without being asked,
        // which is a kill as far as the user is concerned unless the guest had already powered down.
        if (current.state === 'powering-off') return current;
        return { state: 'exited', how: poweredOffByGuest ? 'guest' : 'killed', why: poweredOffByGuest ? undefined : 'The board stopped without being asked to power down.', warnings };
    }
  };

  const start = (): Promise<BoardSessionState> => {
    started ??= (async () => {
      if (current.state !== 'idle') return current;

      const finding = finder({ userPath: options.userPath });
      if (finding.state !== 'ready') {
        setState({ state: 'blocked', why: describeFinding(finding) });
        return current;
      }

      const verdict = inspectPiImage(options.imagePath);
      if (verdict.state !== 'ok') {
        setState({ state: 'blocked', why: describeImageVerdict(verdict) });
        return current;
      }
      warnings = verdict.warnings;

      const plan = planBoot(options.boardId, { imagePath: options.imagePath, program: finding.program });
      if (plan.state !== 'ready') {
        setState({ state: 'blocked', why: describePlan(plan) });
        return current;
      }

      console = startBootConsole({
        command: plan.program,
        args: [...plan.argv, ...(options.extraArgv ?? [])],
        spawnFn: options.spawnFn,
        stopTimeoutMs: options.stopTimeoutMs,
      });
      console.onLine((line) => { for (const listener of lineListeners) listener(line); });
      console.onState((state) => setState(fromConsole(state)));
      setState(fromConsole(console.state()));
      return current;
    })();
    return started;
  };

  const stop = (): Promise<BoardSessionState> => {
    stopping ??= (async () => {
      if (!console) return current;
      if (current.state === 'exited') return current;

      // The guest is only asked to power off when it is sitting at a prompt: anywhere else there is nothing to type at, and the
      // honest answer is that the board had to be stopped rather than shut down.
      if (current.state === 'login-prompt') {
        // Read the host before the state changes: the prompt that got us here was read before the power off subscribed to the raw
        // stream, so it is handed over rather than waited for again.
        const promptHost = current.host;
        setState({ state: 'powering-off' });
        const handle = powerOffGuest({
          send: (line) => console?.write(line),
          user: options.credentials.user,
          password: options.credentials.password,
          timeoutMs: options.powerOffTimeoutMs ?? 60_000,
        });
        // The raw stream, not the lines: a login prompt and a password prompt arrive with no newline after them, so they never
        // become lines, and a power off driven from lines alone would wait for a prompt it had already been given.
        const unsubscribe = console.onRaw((text) => handle.session.feed(text));
        // The other half of "the guest shut itself down" is the process going away, and the exit code decides it: a QEMU that
        // crashed also exits, so exit 0 after the command is a shutdown and anything else is a board that stopped.
        const unsubscribeExit = console.onState((state) => {
          if (state.state === 'exited') handle.session.exited(state.code, state.signal);
          else if (state.state === 'failed') handle.session.crashed(state.why);
        });
        handle.session.feed(`${promptHost} login: `);
        const outcome = await handle.result;
        unsubscribe();
        unsubscribeExit();
        poweredOffByGuest = outcome.how === 'guest';
        const why = outcome.how === 'guest' ? undefined : describePowerOff(outcome);
        await console.stop();
        setState({ state: 'exited', how: poweredOffByGuest ? 'guest' : 'killed', why, warnings });
        return current;
      }

      const why = current.state === 'failed'
        ? 'The board had already failed, so it was stopped rather than shut down.'
        : 'The board had not reached a login prompt, so it was stopped rather than shut down.';
      await console.stop();
      setState({ state: 'exited', how: 'killed', why, warnings });
      return current;
    })();
    return stopping;
  };

  return {
    start,
    state: () => current,
    lines: () => console?.lines() ?? [],
    write: (line) => console?.write(line),
    stop,
    onState: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    onLine: (listener) => { lineListeners.add(listener); return () => lineListeners.delete(listener); },
    pid: () => console?.pid(),
  };
}
