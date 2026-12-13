// Is the port a lease just handed out actually free on this computer? Phase 2 of docs/PLAN-RASPBERRY-PI.md: "One loopback host port
// per device, `ssh -p PORT`, a lease registry that stays stable across reopenings and never hands two projects the same port."
//
// The registry in ports.ts decides which port a device holds, but it cannot know whether some other program on the machine already
// has it: a port is free until something listens on it, and the registry sees only its own leases. This file answers that question
// and picks the first candidate that really is free, so a board does not get a forward onto a port that will fail to bind.
//
// Two rules, both about not lying to the caller:
//   - a port counts as free only when a loopback listener can be bound to it and released again. A probe that cannot tell is not a
//     pass: an error other than "address in use" comes back as a refusal with the reason, not as a free port.
//   - a candidate that is not a port at all is refused before anything is bound. `listen({port: 0})` asks the operating system for
//     any free port, so a probe of 0 would answer about a port it picked rather than about 0, and a negative or oversized number throws
//     out of `listen` instead of coming back as an answer.
//   - the search is bounded. A full range is a sentence naming how many ports were tried, never a silent wait or a port that was
//     never checked.
//
// What this does not do: it does not hold the port. Between the probe releasing it and QEMU binding it there is a window, and a
// caller that needs certainty has to start the board and treat a bind failure at start as a retry. Nothing here starts QEMU.

import { createServer } from 'node:net';

/** True when this computer let us bind loopback on that port, false when it did not, and a refusal when the answer is unknown. */
export type PortProbe = (port: number) => Promise<{ free: true } | { free: false; why: string }>;

export type PickResult =
  | { ok: true; port: number; tried: number[] }
  | { ok: false; why: string; tried: number[] };

/** A port this file will bind: a whole number in 1-65535. */
function isPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

/**
 * Bind loopback on a port and release it at once. A port already in use comes back `free: false` with the reason; any other error
 * comes back as a refusal too, because "we could not tell" must never be read as "it is free". A number that is not a port is
 * refused before anything is bound, so the answer is always about the port that was asked for.
 */
export function loopbackIsFree(port: number): Promise<{ free: true } | { free: false; why: string }> {
  if (!isPort(port)) {
    return Promise.resolve({ free: false, why: `Port ${port} is not a port (a port is a whole number from 1 to 65535).` });
  }
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => {
      const why =
        error.code === 'EADDRINUSE'
          ? `Port ${port} is already in use on this computer.`
          : error.code === 'EACCES'
            ? `Port ${port} needs a permission this app does not have.`
            : `Port ${port} could not be checked (${error.code ?? error.message}).`;
      resolve({ free: false, why });
    });
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      server.close(() => resolve({ free: true }));
    });
  });
}

/**
 * The first port in `candidates` that can really be bound, in the order given. The registry hands out the lowest free port it knows
 * of; this walks from there, so a port taken by another program is skipped and the next one is tried, up to `maxAttempts`.
 */
export async function pickBindablePort(candidates: number[], probe: PortProbe = loopbackIsFree, maxAttempts = 8): Promise<PickResult> {
  const tried: number[] = [];
  for (const port of candidates) {
    if (tried.length >= maxAttempts) break;
    // Refused here as well as in the probe, so an injected probe cannot turn a number that is not a port into a lease. A number
    // that is not a port is not a candidate at all: it is not probed, and it is not counted as tried, so a refusal sentence never
    // names a port this picker did not try.
    if (!isPort(port)) continue;
    tried.push(port);
    const result = await probe(port);
    if (result.free) return { ok: true, port, tried };
  }
  const why =
    tried.length === 0
      ? 'There was no port to try, so this board cannot be given one.'
      : `None of the ${tried.length} port${tried.length === 1 ? '' : 's'} tried (${tried.join(', ')}) could be bound on this computer. Close whatever is using them, or widen the range.`;
  return { ok: false, why, tried };
}
