// A board you can ssh into: the session, the forward's arguments, and the wait for the guest's sshd, composed in the order they have
// to happen. Phase 2 of docs/PLAN-RASPBERRY-PI.md.
//
// The three pieces are deliberately separate files and this one owns only the order, because the order is where the mistakes are:
//   - the forward's arguments are added to the boot command line, not to a running one;
//   - the ssh command is only offered once the board is at a login prompt and the guest's sshd has answered, because a command that
//     fails with "connection refused" while the app says the board is running is the failure this exists to prevent;
//   - asking for the ssh command before that is a refusal with a sentence, not a command that might work, and the state is checked on
//     every call so a command is never offered for a board that has since stopped.
//
// The forward's arguments and the readiness probe arrive as inputs. That is on purpose: ssh.ts and sshReady.ts are in review, and this
// file must not depend on unreviewed code to be reviewable itself. When they land, the caller passes `sshForward(...)` and
// `waitForSsh(...)` and nothing here changes.

import { createBoardSession, type BoardSession, type BoardSessionOptions, type BoardSessionState } from './session';

/** The part of a forward this file needs: the arguments, and where the port ended up. */
export interface BoardSshForward {
  /** The arguments the forward contributes to the boot command line. */
  argv: string[];
  hostAddress: string;
  hostPort: number;
}

/** What the readiness probe answers. Mirrors the shape of `waitForSsh` in sshReady.ts. */
export type SshReadiness =
  | { state: 'ready'; banner: string }
  | { state: 'timeout'; why: string }
  | { state: 'refused'; why: string };

export interface BoardSshOptions {
  /** The board itself: table id, image, credentials, finder. */
  board: BoardSessionOptions;
  /** The forward for this board, from sshForward(...). */
  forward: BoardSshForward;
  /** The readiness probe, from waitForSsh(...). Given the port, answers when the guest's sshd does. */
  waitForSsh: (port: number) => Promise<SshReadiness>;
}

export type SshCommandResult =
  | { state: 'ok'; command: string }
  | { state: 'refused'; why: string };

export interface BoardSsh {
  /** Start the board with the forward attached. Idempotent, never throws. */
  start(): Promise<BoardSessionState>;
  state(): BoardSessionState;
  lines(): string[];
  write(line: string): void;
  /** Wait for the guest's sshd on the forwarded port, but only once the board is at a login prompt. */
  waitUntilSsh(): Promise<SshReadiness>;
  /** The command to type, or a refusal saying why it is not ready yet. */
  sshCommand(user: string): SshCommandResult;
  /** Ask the guest to power off, then make sure the process is gone. */
  stop(): Promise<BoardSessionState>;
  pid(): number | undefined;
}

/**
 * Compose a board, its forward and the readiness wait. Nothing starts until `start()` is called.
 */
export function createBoardSsh(options: BoardSshOptions): BoardSsh {
  const session: BoardSession = createBoardSession({ ...options.board, extraArgv: [...(options.board.extraArgv ?? []), ...options.forward.argv] });
  let readiness: SshReadiness | undefined;
  let waiting: Promise<SshReadiness> | undefined;

  /** Forget what the probe said. Called whenever the board moves to a state where that answer no longer describes it. */
  const forgetReadiness = () => {
    readiness = undefined;
    waiting = undefined;
  };

  const sshCommand = (user: string): SshCommandResult => {
    if (!user) return { state: 'refused', why: 'The command needs the user to log in as.' };
    // The state comes first, on every call, because a readiness answer describes the board only while it is still at a prompt: after
    // the board has stopped, that same answer would hand out a command for a port nothing is listening on.
    const current = session.state();
    if (current.state === 'powering-off') {
      return { state: 'refused', why: 'The board is powering off, so it will not answer. Start it again to get a command.' };
    }
    if (current.state !== 'login-prompt') {
      forgetReadiness();
      return {
        state: 'refused',
        why: `The board is not at a login prompt (it is ${current.state}), so there is nothing to log in to.`,
      };
    }
    if (!readiness) return { state: 'refused', why: 'The board is at a login prompt, but its SSH server has not answered yet.' };
    if (readiness.state !== 'ready') return { state: 'refused', why: readiness.why };
    return { state: 'ok', command: `ssh -p ${options.forward.hostPort} ${user}@${options.forward.hostAddress}` };
  };

  const waitUntilSsh = (): Promise<SshReadiness> => {
    const state = session.state();
    if (state.state !== 'login-prompt') {
      // Not remembered: the board may still reach a prompt, so an early wait is an answer about now, not the board's last word.
      forgetReadiness();
      return Promise.resolve({
        state: 'refused',
        why: `The board is not at a login prompt (it is ${state.state}), so waiting for SSH would wait for something that cannot answer.`,
      });
    }
    waiting ??= (async () => {
      readiness = await options.waitForSsh(options.forward.hostPort);
      return readiness;
    })();
    return waiting;
  };

  return {
    start: async () => {
      // A new run invalidates any answer measured against the previous one.
      forgetReadiness();
      return session.start();
    },
    state: () => session.state(),
    lines: () => session.lines(),
    write: (line) => session.write(line),
    waitUntilSsh,
    sshCommand,
    stop: async () => {
      const stopped = await session.stop();
      forgetReadiness();
      return stopped;
    },
    pid: () => session.pid(),
  };
}
