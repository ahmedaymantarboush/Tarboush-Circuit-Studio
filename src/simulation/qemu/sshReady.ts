// Is the guest's sshd answering on the forwarded port yet? Phase 2 of docs/PLAN-RASPBERRY-PI.md: "One loopback host port per device,
// `ssh -p PORT`". A board takes tens of seconds to reach sshd, and the forward is up as soon as QEMU is: a user who types the ssh
// command when the app says the board is running gets "connection refused" for a while with nothing explaining why.
//
// So this waits, on a clock, and answers one of three things: the guest's sshd answered (ready), it never did before the deadline
// (timeout, with the sentence), or the arguments were wrong (refused). It never hangs and never retries forever.
//
// How "answered" is decided: the first bytes a server sends on an SSH connection are its protocol banner, which starts with
// "SSH-2.0-" (RFC 4253 section 4.2). A listener that accepts and says nothing is not an sshd, and a listener that says something else
// is not one either, so neither counts as ready. That is stricter than "the port accepted a connection", and it is the difference
// between "something is listening" and "ssh will work".
//
// Nothing here starts QEMU, holds a port or opens a session. Each attempt is one short-lived connection, closed as soon as the
// banner is read.

import { connect as netConnect, type Socket } from 'node:net';

export interface SshReadyOptions {
  /** The forwarded loopback port. */
  port: number;
  /** The host to connect to. Loopback only, as the forward is. */
  host?: string;
  /** How long to keep trying. */
  timeoutMs?: number;
  /** How long to wait between attempts. */
  intervalMs?: number;
  /** How long one attempt waits for the banner before it gives up and the next attempt is made. */
  attemptTimeoutMs?: number;
  /** Injected for tests: opens a socket to the host and port. */
  connect?: (host: string, port: number) => Socket;
}

export type SshReadyResult =
  /** The banner arrived. `banner` is the line the guest sent. */
  | { state: 'ready'; banner: string; attempts: number; waitedMs: number }
  /** The deadline passed without a banner. `why` is the sentence for the user. */
  | { state: 'timeout'; why: string; attempts: number; waitedMs: number }
  /** The arguments cannot describe a forward this app makes. */
  | { state: 'refused'; why: string };

/** The start of every SSH protocol banner (RFC 4253 4.2). */
const BANNER_PREFIX = 'SSH-2.0-';
const LOOPBACK = '127.0.0.1';

/** One attempt: connect, wait for the first line, close. Resolves with the banner or with why there was none. */
function attempt(host: string, port: number, timeoutMs: number, connect: (host: string, port: number) => Socket): Promise<{ banner: string } | { why: string }> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: Socket;
    const finish = (result: { banner: string } | { why: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket?.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ why: 'nothing answered in time' }), timeoutMs);
    try {
      socket = connect(host, port);
    } catch (e) {
      finish({ why: e instanceof Error ? e.message : String(e) });
      return;
    }
    let text = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      text += chunk;
      const line = text.split('\n')[0].replace(/\r/g, '');
      if (line.startsWith(BANNER_PREFIX)) finish({ banner: line });
      else if (text.length > 0 && !BANNER_PREFIX.startsWith(text.slice(0, Math.min(text.length, BANNER_PREFIX.length))) && !text.startsWith('SSH-')) {
        finish({ why: `the port answered, but not as an SSH server: ${line.slice(0, 40)}` });
      }
    });
    socket.on('error', (error: NodeJS.ErrnoException) => finish({ why: error.code === 'ECONNREFUSED' ? 'nothing is listening yet' : error.message }));
    socket.on('close', () => finish({ why: 'the connection closed before a banner arrived' }));
  });
}

/**
 * Wait until the guest's sshd answers on the forwarded port, or the deadline passes. The result carries how many attempts were made
 * and how long it waited, so a caller can say "still not up after 60 seconds" rather than "not up".
 */
export async function waitForSsh(options: SshReadyOptions): Promise<SshReadyResult> {
  const host = (options.host ?? LOOPBACK).trim().toLowerCase() === 'localhost' ? LOOPBACK : (options.host ?? LOOPBACK);
  if (host !== LOOPBACK) {
    return { state: 'refused', why: `The forward is only ever on loopback, and ${host} is not.` };
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    return { state: 'refused', why: `${String(options.port)} is not a port to wait on.` };
  }
  const timeoutMs = options.timeoutMs ?? 60_000;
  const intervalMs = options.intervalMs ?? 500;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? 1500;
  const connect = options.connect ?? ((h: string, p: number) => netConnect({ host: h, port: p }));
  const started = Date.now();
  let attempts = 0;
  let lastWhy = 'nothing has been tried yet';

  while (Date.now() - started < timeoutMs) {
    attempts += 1;
    const result = await attempt(host, options.port, attemptTimeoutMs, connect);
    if ('banner' in result) {
      return { state: 'ready', banner: result.banner, attempts, waitedMs: Date.now() - started };
    }
    lastWhy = result.why;
    if (Date.now() - started >= timeoutMs) break;
    await new Promise((r) => setTimeout(r, Math.min(intervalMs, Math.max(0, timeoutMs - (Date.now() - started)))));
  }

  return {
    state: 'timeout',
    why: `The board's SSH server did not answer on ${host}:${options.port} within ${Math.round(timeoutMs / 1000)} seconds (last attempt: ${lastWhy}). It may still be booting.`,
    attempts,
    waitedMs: Date.now() - started,
  };
}

/** One sentence for the user. A ready board names the banner it saw; a timeout says how long it waited and why the last attempt failed. */
export function describeSshReady(result: SshReadyResult): string {
  switch (result.state) {
    case 'ready':
      return `SSH is answering (${result.banner}) after ${(result.waitedMs / 1000).toFixed(1)} seconds.`;
    case 'timeout':
      return result.why;
    case 'refused':
      return result.why;
  }
}
