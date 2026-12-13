// The loopback port probe (Phase 2 of docs/PLAN-RASPBERRY-PI.md). The cases bind real sockets on 127.0.0.1, so they prove the probe
// against the operating system rather than against a stub; the picker is driven by an injected probe so the search itself is
// deterministic.
import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { loopbackIsFree, pickBindablePort, type PortProbe } from '../simulation/qemu/portProbe';

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Hold a port on loopback, the way another program on the machine would. */
async function occupy(): Promise<number> {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('expected a port');
  return address.port;
}

describe('checking one port', () => {
  it('reports a port it can bind as free', async () => {
    const port = await occupy();
    // The port is held by this test, so it is not free; once released it is.
    const held = await loopbackIsFree(port);
    expect(held.free).toBe(false);
    if (!held.free) expect(held.why).toContain('already in use');
    await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()));
    const released = await loopbackIsFree(port);
    expect(released).toEqual({ free: true });
  });

  it('never reads a failure to check as a free port', async () => {
    // Port 1 needs privilege on every platform this app runs on, so the check fails for a reason that is not "in use".
    const result = await loopbackIsFree(1);
    expect(result.free).toBe(false);
    if (!result.free) expect(result.why).toMatch(/needs a permission|could not be checked/);
  });
});

describe('candidates that are not ports', () => {
  it('refuses 0 instead of binding an ephemeral port', async () => {
    // loopbackIsFree(0) binds a port the operating system chooses, so "port 0 is free" is not a fact about port 0.
    const result = await loopbackIsFree(0);
    expect(result.free).toBe(false);
    if (!result.free) expect(result.why).toContain('not a port');
  });

  it('never takes a candidate that is not a port, even when the probe calls it free', async () => {
    // An injected probe is a path that exists, so the guard in the picker has to be the thing that holds, not the real probe's
    // refusal: a probe that answers free for 0 must still not get 0 handed to a board.
    const asked: number[] = [];
    const picked = await pickBindablePort([0, 61000], async (port): Promise<{ free: true } | { free: false; why: string }> => {
      asked.push(port);
      return { free: true };
    });
    expect(picked.ok).toBe(true);
    if (!picked.ok) throw new Error('expected a port');
    expect(picked.port).toBe(61000);
    expect(asked).toEqual([61000]);
    expect(picked.tried).toEqual([61000]);
  });

  it('names only the ports it tried when it refuses', async () => {
    const result = await pickBindablePort([0, 70000, 22.5], async (port): Promise<{ free: true } | { free: false; why: string }> => ({
      free: false,
      why: `Port ${port} is in use.`,
    }));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    expect(result.tried).toEqual([]);
    expect(result.why).toContain('There was no port to try');
    expect(result.why).not.toContain('None of the');
  });

  it('refuses a candidate outside 1-65535 without throwing', async () => {
    for (const port of [-1, 65536, 70000, 22.5]) {
      const result = await loopbackIsFree(port);
      expect(result.free).toBe(false);
      if (!result.free) expect(result.why).toContain('not a port');
    }
    // And through the picker: a bad candidate is skipped and the good one is taken, never an exception.
    const picked = await pickBindablePort([0, 70000, 61000], async (port): Promise<{ free: true } | { free: false; why: string }> =>
      port === 61000 ? { free: true } : { free: false, why: `Port ${port} is in use.` },
    );
    expect(picked.ok).toBe(true);
    if (picked.ok) expect(picked.port).toBe(61000);
  });
});

describe('picking the first port that can really be bound', () => {
  it('skips a port another program holds and takes the next one', async () => {
    const taken = await occupy();
    const result = await pickBindablePort([taken, taken + 1, taken + 2], loopbackIsFree);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a port');
    expect(result.port).toBe(taken + 1);
    expect(result.tried).toEqual([taken, taken + 1]);
    // And the one it picked can really be bound by someone else afterwards.
    expect(await loopbackIsFree(result.port)).toEqual({ free: true });
  });

  it('walks past several taken ports', async () => {
    const first = await occupy();
    const second = await occupy();
    const result = await pickBindablePort([first, second, first + 1, second + 1, first + 2, second + 2, first + 3], loopbackIsFree);
    // It must land on a port that is free, whatever the order of the occupied ones.
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a port');
    expect(await loopbackIsFree(result.port)).toEqual({ free: true });
  });

  it('refuses with the ports it tried when none of them can be bound', async () => {
    const probe: PortProbe = async (port) => ({ free: false, why: `Port ${port} is already in use on this computer.` });
    const result = await pickBindablePort([61000, 61001, 61002], probe);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    expect(result.tried).toEqual([61000, 61001, 61002]);
    expect(result.why).toContain('None of the 3 ports tried (61000, 61001, 61002)');
  });

  it('stops at the attempt limit and says how many it tried', async () => {
    const probe: PortProbe = async () => ({ free: false, why: 'taken' });
    const result = await pickBindablePort([61000, 61001, 61002, 61003, 61004], probe, 2);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    expect(result.tried).toEqual([61000, 61001]);
    expect(result.why).toContain('None of the 2 ports tried');
  });

  it('refuses when there is nothing to try', async () => {
    const result = await pickBindablePort([], async () => ({ free: true }));
    expect(result).toEqual({ ok: false, why: 'There was no port to try, so this board cannot be given one.', tried: [] });
  });

  it('takes the first candidate when it is free, without probing further', async () => {
    const probed: number[] = [];
    const probe: PortProbe = async (port) => { probed.push(port); return { free: true }; };
    const result = await pickBindablePort([61000, 61001], probe);
    expect(result).toEqual({ ok: true, port: 61000, tried: [61000] });
    expect(probed).toEqual([61000]);
  });
});
