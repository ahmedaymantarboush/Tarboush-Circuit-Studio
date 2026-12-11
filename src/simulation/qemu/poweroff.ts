// Asking the guest to power off, instead of killing it. Phase 1 of docs/PLAN-RASPBERRY-PI.md: "power off cleanly".
//
// A kill leaves the image's filesystem as the guest last wrote it. The clean way is the guest's own `poweroff`, typed at the serial
// console: log in, run `sudo poweroff`, wait for the kernel to say it halted. That is what this file drives. It is a state machine
// over a transport it does not own, so it can be tested without a board and used by whatever console ends up holding the serial
// line:
//
//   const { session, result } = powerOffGuest({ send: (line) => console.write(line), user: 'pi', password: 'raspberry' });
//   console.onLine((line) => session.feed(line));
//   const outcome = await result;            // 'guest', 'refused' or 'timeout'
//
// THE CONSOLE CAN WRITE. `src/simulation/qemu/console.ts` spawns the guest with `stdio: ['pipe', 'pipe', 'pipe']` and exposes
// `write(line)`, which appends the newline a getty expects and drops the line rather than throwing once the board has exited. That
// is the transport this file drives; the console owns it, this file does not.
//
// Nothing here claims more than it saw: the 'guest' outcome carries the evidence it rests on, either the guest's own halt message
// or the process going away after the command was sent, and the sentence the user reads says which one. A wrong password, a refusal
// from sudo, or a console that never answers ends in 'refused' or 'timeout', and the caller kills the process as before.

/** Remove ANSI escape sequences, so a prompt can be recognised even when the guest coloured it. */
function stripAnsiLike(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001B\[[0-9;?]*[ -/]*[@-~]/g, '');
}

export type PowerOffStep = 'login' | 'password' | 'shell' | 'poweroff';

export type PowerOffOutcome =
  /** The guest is down, and `via` says which evidence says so: its own halt message, or the process going away after the command
   * was sent. The two are not the same fact and the sentence for each says only its own. */
  | { how: 'guest'; steps: PowerOffStep[]; via: 'halt' | 'exit' }
  /** The guest answered but would not do it: a refused login, a refused sudo, no poweroff command. */
  | { how: 'refused'; steps: PowerOffStep[]; why: string }
  /** The guest stopped answering. The caller kills the process; nothing here pretends that was a shutdown. */
  | { how: 'timeout'; steps: PowerOffStep[]; why: string };

export interface PowerOffOptions {
  /** Sends one line to the guest, without the newline. */
  send: (line: string) => void;
  /** The user to log in as. Raspberry Pi OS asks for one at first boot. */
  user: string;
  /** The password. An empty string sends an empty line, which is what an image with no password set expects. */
  password: string;
  /** How long to wait for the guest to halt before giving up. */
  timeoutMs?: number;
  /** The command to run once a shell prompt appears. `sudo poweroff` unless the shell is already root. */
  command?: string;
  /** How many times the guest may reprint a login prompt before the login counts as refused. */
  loginAttempts?: number;
}

/** `getty` prints "host login: ", with no newline after it. Both patterns are anchored to the whole text they are given: a
 * complete line, or the unfinished tail since the last newline. A prompt mentioned mid-line is not a prompt. */
const LOGIN_RE = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*) login: ?$/;
const PASSWORD_RE = /^\s*Password: ?$/;
/** A shell prompt has a shape, not just a last character: `user@host:path$ `, `root@host:~# `, or a bare `$`/`#` from a shell with
 * no prompt string set. A line that merely ends in `$` or `#` is not a prompt, so a motd or `Last login:` line carrying one does not
 * fire the command before the shell is up. */
const SHELL_RE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9._-]*:[^\s]*?\s?)?[$#]$/;
const HALT_MARKERS = ['Power down', 'System halted', 'reboot: Power down', 'systemd-shutdown', 'The system is going down'];
/** A refusal answers something that was typed, so each of these counts only once the step it can follow has been taken: `Login
 * incorrect` follows the password, and the shell and sudo answers follow the command. A boot log that happens to carry one of
 * these strings has been asked nothing and must not end the session. */
const REFUSAL_MARKERS: ReadonlyArray<{ marker: string; after: PowerOffStep }> = [
  { marker: 'Login incorrect', after: 'password' },
  { marker: 'not in the sudoers', after: 'poweroff' },
  { marker: 'command not found', after: 'poweroff' },
  { marker: 'Permission denied', after: 'poweroff' },
  { marker: 'Authentication failure', after: 'poweroff' },
];

/**
 * The state machine. `feed` takes one line of console output; `exited` reports the process going away. Both are safe to call
 * after an outcome; the first outcome wins.
 */
export class PowerOffSession {
  private pending = '';
  private steps: PowerOffStep[] = [];
  private outcome: PowerOffOutcome | undefined;
  private loginsSeen = 0;
  private sentPowerOff = false;
  private readonly attempts: number;

  constructor(private readonly options: PowerOffOptions) {
    this.attempts = options.loginAttempts ?? 2;
  }

  /** The outcome so far, if there is one. */
  result(): PowerOffOutcome | undefined {
    return this.outcome;
  }

  /** The steps completed, in order. */
  done(): PowerOffStep[] {
    return [...this.steps];
  }

  private listeners = new Set<(outcome: PowerOffOutcome) => void>();

  /** Called once, when the session reaches an outcome. Returns an unsubscribe function. */
  onOutcome(listener: (outcome: PowerOffOutcome) => void): () => void {
    if (this.outcome) listener(this.outcome);
    else this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private finish(outcome: PowerOffOutcome): void {
    if (this.outcome) return;
    this.outcome = outcome;
    for (const listener of this.listeners) listener(outcome);
  }

  /** Text from the console as it arrived: it may hold several lines and an unfinished last one. The tail is kept, because a
   * login prompt arrives with no newline after it. */
  feed(chunk: string): void {
    if (this.outcome) return;
    this.pending += stripAnsiLike(chunk).replace(/\r/g, '');
    for (;;) {
      const nl = this.pending.indexOf('\n');
      if (nl === -1) break;
      const line = this.pending.slice(0, nl);
      this.pending = this.pending.slice(nl + 1);
      this.processLine(line);
      if (this.outcome) return;
    }
    this.processTail();
  }

  /** One complete line, already split by the caller. */
  feedLine(line: string): void {
    if (this.outcome) return;
    this.processLine(stripAnsiLike(line).replace(/\r/g, ''));
  }

  /** The unfinished text since the last newline: where the prompt lives. Consumed once it has been answered. */
  private processTail(): void {
    if (this.outcome) return;
    const tail = this.pending.trimEnd();
    if (!tail) return;
    this.markers(tail);
    if (this.outcome) return;
    if (this.answered(tail)) this.pending = '';
  }

  /** Answers a prompt at the end of the stream, or a whole line. Returns true when the text was a prompt this session acted on. */
  private answered(text: string): boolean {
    const line = text.trimEnd();
    if (!line) return false;
    if (LOGIN_RE.test(line)) {
      this.loginsSeen += 1;
      if (this.loginsSeen > this.attempts) {
        this.finish({ how: 'refused', steps: this.done(), why: `The guest asked for a login ${this.loginsSeen} times, so the user or password was not accepted.` });
        return true;
      }
      if (this.steps.includes('login')) return true;
      this.options.send(this.options.user);
      this.steps.push('login');
      return true;
    }
    if (PASSWORD_RE.test(line) && this.steps.includes('login') && !this.steps.includes('password')) {
      this.options.send(this.options.password);
      this.steps.push('password');
      return true;
    }
    if (this.steps.includes('password') && !this.sentPowerOff && SHELL_RE.test(line)) {
      const command = this.options.command ?? (line.endsWith('#') ? 'poweroff' : 'sudo poweroff');
      this.options.send(command);
      this.steps.push('shell');
      this.steps.push('poweroff');
      this.sentPowerOff = true;
      return true;
    }
    return false;
  }

  /** The halt and refusal messages. A halt counts only after the command, and a refusal only after the step it can follow. */
  private markers(line: string): void {
    for (const { marker, after } of REFUSAL_MARKERS) {
      if (!this.steps.includes(after)) continue;
      if (line.includes(marker)) {
        this.finish({ how: 'refused', steps: this.done(), why: `The guest answered: ${line.trim()}` });
        return;
      }
    }
    for (const marker of HALT_MARKERS) {
      if (line.includes(marker) && this.sentPowerOff) {
        this.finish({ how: 'guest', steps: this.done(), via: 'halt' });
        return;
      }
    }
  }

  private processLine(rawLine: string): void {
    if (this.outcome) return;
    const line = rawLine.trimEnd();
    if (!line) return;
    this.markers(line);
    if (this.outcome) return;
    this.answered(line);
  }

  /**
   * The process went away. An exit after the command was sent counts as a shutdown only when it is code 0: a QEMU that crashed
   * also exits, and so does one a caller killed, so the code is part of the decision and not a detail. A signal, a non-zero code,
   * or an exit before the command was sent is a board that stopped, never one that shut itself down.
   */
  exited(code: number | null = null, signal: NodeJS.Signals | null = null): void {
    if (this.outcome) return;
    if (!this.sentPowerOff) {
      this.finish({ how: 'refused', steps: this.done(), why: 'The board stopped before it could be asked to power down.' });
      return;
    }
    if (signal) {
      this.finish({ how: 'refused', steps: this.done(), why: `The board was killed by ${signal} after the poweroff command, so it did not shut itself down.` });
      return;
    }
    if (code === 0) {
      this.finish({ how: 'guest', steps: this.done(), via: 'exit' });
      return;
    }
    this.finish({
      how: 'refused',
      steps: this.done(),
      why: `The board exited with code ${code ?? 'unknown'} after the poweroff command, so it stopped rather than powered down.`,
    });
  }

  /** The console reported a failure while the power off was in progress: a panic is not a shutdown, whatever the exit code says. */
  crashed(why: string): void {
    if (this.outcome) return;
    this.finish({ how: 'refused', steps: this.done(), why });
  }

  /** The caller's clock ran out. */
  timedOut(): void {
    if (this.outcome) return;
    const last = this.steps[this.steps.length - 1];
    const why = last
      ? `The guest never finished powering down after the ${last} step, so it was stopped instead.`
      : 'The guest never asked for a login, so it was stopped instead.';
    this.finish({ how: 'timeout', steps: this.done(), why });
  }
}

export interface PowerOffHandle {
  session: PowerOffSession;
  /** Resolves with the outcome: the guest's own power down, a refusal, or the clock running out. Never rejects. */
  result: Promise<PowerOffOutcome>;
}

/**
 * Drive a power off over a transport. The timer is armed here, so a caller cannot forget it; the caller still owns the process and
 * must kill it when the outcome is not `guest`.
 */
export function powerOffGuest(options: PowerOffOptions): PowerOffHandle {
  const session = new PowerOffSession(options);
  const timeoutMs = options.timeoutMs ?? 60_000;
  const result = new Promise<PowerOffOutcome>((resolve) => {
    const timer = setTimeout(() => session.timedOut(), timeoutMs);
    session.onOutcome((outcome) => {
      clearTimeout(timer);
      resolve(outcome);
    });
  });
  return { session, result };
}

/** One sentence for the user, in the terms the outcome actually supports. */
export function describePowerOff(outcome: PowerOffOutcome): string {
  switch (outcome.how) {
    case 'guest':
      return outcome.via === 'halt'
        ? 'The board powered itself down, so the image on disk is as the guest left it.'
        : 'The board stopped after the power off was sent, so the guest had its chance to shut down cleanly.';
    case 'refused':
      return `The board could not be powered down: ${outcome.why}`;
    case 'timeout':
      return outcome.why;
  }
}
