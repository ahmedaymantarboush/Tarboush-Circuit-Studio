// SSH into an emulated board from the host: the QEMU arguments that forward a loopback host port to the guest's sshd, and the
// command the user types. Phase 2 of docs/PLAN-RASPBERRY-PI.md: "One loopback host port per device, `ssh -p PORT`, a lease registry
// that stays stable across reopenings and never hands two projects the same port."
//
// The port itself comes from the registry in ports.ts; this file only turns a leased port into arguments. It never binds, listens or
// connects, and it never starts anything.
//
// Two things are deliberate and both are about not promising more than is built:
//   - The forward is on loopback only, 127.0.0.1. Putting a board on the user's real network is a separate opt-in with its own
//     notice (Phase 9), so an address that is not loopback is refused here rather than quietly honoured. `localhost` is accepted
//     because it means the same thing and is normalised; IPv6 loopback is refused rather than emitted in a syntax this file has not
//     verified.
//   - The network device is QEMU's `usb-net`, because on the raspi boards the onboard Ethernet is not modelled and the plan's label
//     for them already says "Network is a virtual USB adapter". QEMU's own documentation gives exactly this pairing for user-mode
//     networking: `-netdev user,id=net0 -device usb-net,netdev=net0`, and `-netdev user,hostfwd=...` is what redirects a host
//     connection to the guest (docs/system/devices/usb.rst and docs/system/devices/net.rst, read 2026-12-13).
//
// Not proven here: nothing has been connected to. The Windows loopback path is untested, which the plan already says
// ("Windows: loopback TCP instead of UNIX sockets ... marked untested"), and no real sshd has answered on a forwarded port.

/** The part of a lease this file needs. Kept structural so a caller can pass a PortLease or a number it read from one. */
export interface ForwardedPort {
  /** The host port, from the lease registry. */
  hostPort: number;
  /** The host address to listen on. Only loopback is accepted. */
  hostAddress?: string;
  /** The port inside the guest. sshd listens on 22. */
  guestPort?: number;
  /** The netdev id, unique within one QEMU command line. */
  netdevId?: string;
}

export type SshForward =
  | {
      state: 'ok';
      /** The arguments to add to a boot command line, in order. */
      argv: string[];
      hostAddress: string;
      hostPort: number;
      guestPort: number;
      netdevId: string;
    }
  | { state: 'refused'; why: string };

/** The only host addresses this file will forward on. */
const LOOPBACK = '127.0.0.1';
const LOWEST_PORT = 1024;

/**
 * Turn a leased host port into the QEMU arguments for an SSH forward, or refuse with a sentence. The default guest port is 22 and
 * the default netdev id is net0.
 */
export function sshForward(options: ForwardedPort): SshForward {
  const requested = (options.hostAddress ?? LOOPBACK).trim().toLowerCase();
  const hostAddress = requested === 'localhost' ? LOOPBACK : requested;
  if (hostAddress !== LOOPBACK) {
    return {
      state: 'refused',
      why: `The SSH forward is only ever on loopback, and ${options.hostAddress} is not. Putting a board on your real network is a separate choice with its own notice, and it is not part of this version.`,
    };
  }
  const hostPort = options.hostPort;
  if (!Number.isInteger(hostPort) || hostPort < LOWEST_PORT || hostPort > 65535) {
    return { state: 'refused', why: `${String(hostPort)} is not a host port this app can forward: it must be a whole number from ${LOWEST_PORT} to 65535.` };
  }
  const guestPort = options.guestPort ?? 22;
  if (!Number.isInteger(guestPort) || guestPort < 1 || guestPort > 65535) {
    return { state: 'refused', why: `${String(guestPort)} is not a port inside the guest: it must be a whole number from 1 to 65535.` };
  }
  const netdevId = options.netdevId ?? 'net0';
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(netdevId)) {
    return { state: 'refused', why: `"${netdevId}" is not a usable network device id: QEMU accepts letters, digits, dot, dash and underscore.` };
  }
  return {
    state: 'ok',
    argv: ['-netdev', `user,id=${netdevId},hostfwd=tcp:${hostAddress}:${hostPort}-:${guestPort}`, '-device', `usb-net,netdev=${netdevId}`],
    hostAddress,
    hostPort,
    guestPort,
    netdevId,
  };
}

/**
 * Add a forward's arguments to a boot command line. Only a ready forward can be passed: a refusal has no arguments, so there is no
 * way to append nothing and believe a network was configured.
 */
export function appendForward(argv: readonly string[], forward: Extract<SshForward, { state: 'ok' }>): string[] {
  return [...argv, ...forward.argv];
}

/** The command the user types in their own terminal. The user is the one the image was set up with; Raspberry Pi OS asks for one
 * at first boot, so it is passed in rather than assumed. */
export function sshCommand(forward: Extract<SshForward, { state: 'ok' }>, user: string): string {
  if (!user) throw new Error('sshCommand needs the user to log in as.');
  return `ssh -p ${forward.hostPort} ${user}@${forward.hostAddress}`;
}

/** One sentence for the user: what was forwarded, or why it was not. It says "forwarded", not "reachable": nothing in this file
 * binds, listens or connects, so reachability is the readiness wait's fact to state, not this one's. */
export function describeSshForward(forward: SshForward): string {
  if (forward.state === 'refused') return forward.why;
  return `The board's port ${forward.guestPort} is forwarded to this computer at ${forward.hostAddress}:${forward.hostPort}.`;
}
