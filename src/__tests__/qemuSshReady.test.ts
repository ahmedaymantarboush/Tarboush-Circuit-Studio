// The readiness check for the forwarded SSH port (Phase 2 of docs/PLAN-RASPBERRY-PI.md). Real listeners on 127.0.0.1 for the
// connection cases: one that speaks an SSH banner, one that accepts and says nothing, one that says something else, and one port
// with nothing on it. Nothing here starts a board.
import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { describeSshReady, waitForSsh } from '../simulation/qemu/sshReady';

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Listen on loopback and run `onConnection` for each client. Returns the port. */
async function listen(onConnection: (socket: import('node:net').Socket) => void): Promise<number> {
  const server = createServer(onConnection);
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('expected a port');
  return address.port;
}

/** A port with nothing listening on it: bind one, note it, close it. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('expected a port');
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return address.port;
}

describe('a guest that answers', () => {
  it('is ready as soon as the banner arrives', async () => {
    const port = await listen((socket) => socket.write('SSH-2.0-OpenSSH_9.2p1 Debian-2\r\n'));
    const result = await waitForSsh({ port, timeoutMs: 3000, intervalMs: 50 });
    expect(result.state).toBe('ready');
    if (result.state !== 'ready') throw new Error('expected ready');
    expect(result.banner).toBe('SSH-2.0-OpenSSH_9.2p1 Debian-2');
    expect(result.attempts).toBe(1);
    expect(describeSshReady(result)).toContain('SSH is answering');
  });

  it('waits for a guest that is still booting, then reports ready', async () => {
    // The first two connections are refused because nothing is listening yet; then the sshd appears.
    const port = await freePort();
    let server: Server | undefined;
    setTimeout(() => {
      server = createServer((socket) => socket.write('SSH-2.0-OpenSSH_9.0\r\n'));
      servers.push(server);
      server.listen({ port, host: '127.0.0.1', exclusive: true });
    }, 300);
    const result = await waitForSsh({ port, timeoutMs: 5000, intervalMs: 100 });
    expect(result.state).toBe('ready');
    if (result.state !== 'ready') throw new Error('expected ready');
    expect(result.attempts).toBeGreaterThan(1);
  });
});

describe('a guest that does not answer', () => {
  it('times out with the sentence, the attempts and the wait', async () => {
    const port = await freePort();
    const result = await waitForSsh({ port, timeoutMs: 400, intervalMs: 100 });
    expect(result.state).toBe('timeout');
    if (result.state !== 'timeout') throw new Error('expected a timeout');
    expect(result.attempts).toBeGreaterThan(1);
    expect(result.waitedMs).toBeGreaterThanOrEqual(350);
    expect(result.why).toContain('did not answer');
    expect(result.why).toContain('nothing is listening yet');
    expect(result.why).toContain('may still be booting');
  });

  it('does not count a listener that accepts and says nothing', async () => {
    const port = await listen(() => { /* accept and stay silent */ });
    const result = await waitForSsh({ port, timeoutMs: 600, intervalMs: 100, attemptTimeoutMs: 150 });
    expect(result.state).toBe('timeout');
    if (result.state !== 'timeout') throw new Error('expected a timeout');
    expect(result.why).toContain('nothing answered in time');
  });

  it('does not count a listener that says something else', async () => {
    const port = await listen((socket) => socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'));
    const result = await waitForSsh({ port, timeoutMs: 500, intervalMs: 100 });
    expect(result.state).toBe('timeout');
    if (result.state !== 'timeout') throw new Error('expected a timeout');
    expect(result.why).toContain('not as an SSH server');
  });
});

describe('banners the RFC allows that are not 2.0', () => {
  it('accepts a 1.99 banner instead of calling the wait a timeout', async () => {
    // RFC 4253 4.2: a server that speaks both protocols sends "SSH-1.99-". It answered, so "nothing answered in time" would be false.
    const port = await listen((socket) => socket.write('SSH-1.99-OpenSSH_3.9p1\r\n'));
    const result = await waitForSsh({ port, timeoutMs: 3000, intervalMs: 50 });
    expect(result.state).toBe('ready');
    if (result.state !== 'ready') throw new Error(`expected ready, got ${JSON.stringify(result)}`);
    expect(result.banner).toBe('SSH-1.99-OpenSSH_3.9p1');
    expect(result.attempts).toBe(1);
  });
});

describe('the wait says only what it did', () => {
  it('accepts a padded loopback host, the way the forward does', async () => {
    const port = await listen((socket) => socket.write('SSH-2.0-Test\r\n'));
    for (const host of [' 127.0.0.1 ', ' LocalHost ']) {
      const result = await waitForSsh({ port, host, timeoutMs: 3000 });
      expect(result.state).toBe('ready');
    }
  });

  it('never prints a wait of zero seconds, and does not outlast its own deadline', async () => {
    const silent = await listen(() => { /* accept and stay silent */ });
    const short = await waitForSsh({ port: silent, timeoutMs: 300, intervalMs: 100, attemptTimeoutMs: 1500 });
    expect(short.state).toBe('timeout');
    if (short.state !== 'timeout') throw new Error('expected a timeout');
    expect(short.why).not.toContain('within 0 seconds');
    expect(short.why).toContain('about 1 second');
    // A deadline of one second with an attempt timeout of 1.5 seconds must still end near one second, not 1.5.
    const oneSecond = await waitForSsh({ port: silent, timeoutMs: 1000, intervalMs: 100, attemptTimeoutMs: 1500 });
    expect(oneSecond.state).toBe('timeout');
    if (oneSecond.state !== 'timeout') throw new Error('expected a timeout');
    expect(oneSecond.waitedMs).toBeLessThan(1200);
    expect(oneSecond.why).toContain('about 1 second');
  });
});

describe('arguments this app would never produce', () => {
  it('refuses a host that is not loopback', async () => {
    for (const host of ['0.0.0.0', '192.168.1.10', '::1']) {
      const result = await waitForSsh({ port: 61000, host, timeoutMs: 10 });
      expect(result.state).toBe('refused');
      if (result.state !== 'refused') throw new Error('expected a refusal');
      expect(result.why).toContain('only ever on loopback');
    }
  });

  it('refuses a port that is not one', async () => {
    for (const port of [0, 70000, 22.5]) {
      const result = await waitForSsh({ port, timeoutMs: 10 });
      expect(result.state).toBe('refused');
    }
  });

  it('accepts localhost as loopback', async () => {
    const port = await listen((socket) => socket.write('SSH-2.0-Test\r\n'));
    const result = await waitForSsh({ port, host: 'localhost', timeoutMs: 3000 });
    expect(result.state).toBe('ready');
  });
});
