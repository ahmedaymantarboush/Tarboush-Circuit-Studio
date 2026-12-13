// One loopback host port per emulated board, handed out by a registry that stays stable across reopenings and never gives two
// devices the same port. Phase 2 of docs/PLAN-RASPBERRY-PI.md: "One loopback host port per device, `ssh -p PORT`, a lease registry
// that stays stable across reopenings and never hands two projects the same port."
//
// Decision, taken here rather than waited on (2026-12-13): this registry is built before the Phase 1 wiring, because the wiring
// needs the panel lane and this does not. Rejected alternative: wait for the panel lane and build nothing until it lands, which
// would leave the lane idle on work that is pure logic and testable today. Recorded in this header and in the commit message; the
// repository has no decision log file, and /memory is maintained by the indexers, not by this task.
//
// Second decision: the port range. The default is 61000-61199, outside Linux's ephemeral range (32768-60999), so the kernel does
// not hand the same port to something else while a board holds it. Rejected alternative: 49152-65535, the IANA dynamic range,
// which is where the OS takes its own ephemeral ports on Windows and macOS and would collide with the lease.
//
// What this file does not do: it does not bind, listen or connect. It decides numbers. A port is a claim until something listens on
// it, and the caller is responsible for the bind, for reporting a port that is taken on the host, and for asking the registry for a
// replacement when that happens.
//
// Nothing here reads or writes a file. A registry is serialised with `toJSON()` and restored with `fromJSON()`, so the caller owns
// where the record lives (the project file, the app's config, wherever it already keeps state).

/** One device's claim on one host port. */
export interface PortLease {
  projectId: string;
  deviceId: string;
  port: number;
}

export interface PortRange {
  start: number;
  /** Inclusive. */
  end: number;
}

export type LeaseResult =
  | { ok: true; lease: PortLease; reused: boolean }
  | { ok: false; why: string };

export interface PortRegistryOptions {
  /** The ports this registry may hand out. Defaults to 61000-61199. */
  range?: PortRange;
  /** Ports that are never handed out, such as the port the app's own local server listens on. */
  reserved?: number[];
  /** Leases restored from wherever the caller keeps them. A port claimed twice keeps its first holder; the rest are dropped. */
  leases?: PortLease[];
}

/** 61000-61199: 200 devices, outside Linux's ephemeral range (32768-60999) and outside the ports a dev server usually takes. */
export const DEFAULT_PORT_RANGE: PortRange = { start: 61000, end: 61199 };

/** The lowest port a lease may use: below 1024 needs privilege on every platform. */
const LOWEST_PORT = 1024;

function isValidRange(range: PortRange): boolean {
  return (
    Number.isInteger(range.start) &&
    Number.isInteger(range.end) &&
    range.start >= LOWEST_PORT &&
    range.end <= 65535 &&
    range.start <= range.end
  );
}

/**
 * The leases of one app: which device holds which port, and the rule that two of them never hold the same one.
 *
 * The order is deliberate. A lease is granted the lowest port that is free, so the same set of leases always produces the same
 * numbers, and a released port is the next one handed out. Restoring a saved registry therefore reopens every device on the port
 * it had, which is what makes an `ssh -p 61003` command still work tomorrow.
 */
export class PortRegistry {
  private readonly range: PortRange;
  private readonly reserved: Set<number>;
  private readonly held = new Map<string, PortLease>();
  private readonly warnings: string[] = [];

  constructor(options: PortRegistryOptions = {}) {
    const range = options.range ?? DEFAULT_PORT_RANGE;
    if (!isValidRange(range)) {
      throw new Error(`The port range ${range.start}-${range.end} is not usable: it must be between ${LOWEST_PORT} and 65535, and start at or below its end.`);
    }
    this.range = { ...range };
    this.reserved = new Set(options.reserved ?? []);
    for (const lease of options.leases ?? []) {
      if (!Number.isInteger(lease.port) || lease.port < this.range.start || lease.port > this.range.end) {
        this.warnings.push(`Dropped the lease for ${lease.projectId}/${lease.deviceId}: port ${lease.port} is outside ${this.range.start}-${this.range.end}.`);
        continue;
      }
      if (this.reserved.has(lease.port)) {
        this.warnings.push(`Dropped the lease for ${lease.projectId}/${lease.deviceId}: port ${lease.port} is reserved.`);
        continue;
      }
      const clash = this.leaseHoldingPort(lease.port);
      if (clash) {
        this.warnings.push(
          `Dropped the lease for ${lease.projectId}/${lease.deviceId}: port ${lease.port} is already held by ${clash.projectId}/${clash.deviceId}.`,
        );
        continue;
      }
      if (this.held.has(keyOf(lease.projectId, lease.deviceId))) {
        this.warnings.push(`Dropped the lease for ${lease.projectId}/${lease.deviceId}: that device already has a lease.`);
        continue;
      }
      this.held.set(keyOf(lease.projectId, lease.deviceId), { projectId: lease.projectId, deviceId: lease.deviceId, port: lease.port });
    }
  }

  /** The range this registry hands out. */
  ports(): PortRange {
    return { ...this.range };
  }

  /** Anything dropped while restoring, in the caller's words. Empty when every saved lease was usable. */
  restoreWarnings(): string[] {
    return [...this.warnings];
  }

  /** The lease a device holds, if it holds one. */
  leaseFor(projectId: string, deviceId: string): PortLease | undefined {
    return this.held.get(keyOf(projectId, deviceId));
  }

  /** The device holding a port, if any. */
  leaseHoldingPort(port: number): PortLease | undefined {
    for (const lease of this.held.values()) if (lease.port === port) return lease;
    return undefined;
  }

  /** Every lease, by port. */
  leases(): PortLease[] {
    return [...this.held.values()].sort((a, b) => a.port - b.port);
  }

  /**
   * Claim a port for a device. The same device asking twice gets the same port and `reused: true`; a new device gets the lowest
   * free port in the range. When the range is full the answer is a sentence, never a port that is already held.
   */
  lease(projectId: string, deviceId: string): LeaseResult {
    if (!projectId || !deviceId) return { ok: false, why: 'A lease needs both a project and a device.' };
    const existing = this.leaseFor(projectId, deviceId);
    if (existing) return { ok: true, lease: { ...existing }, reused: true };
    for (let port = this.range.start; port <= this.range.end; port++) {
      if (this.reserved.has(port) || this.leaseHoldingPort(port)) continue;
      const lease: PortLease = { projectId, deviceId, port };
      this.held.set(keyOf(projectId, deviceId), lease);
      return { ok: true, lease: { ...lease }, reused: false };
    }
    return {
      ok: false,
      why: `Every port from ${this.range.start} to ${this.range.end} is in use or reserved, so this board cannot be given one. Stop another board, or widen the range.`,
    };
  }

  /** Give a port back. Returns true when a lease existed. The port becomes the next one handed out. */
  release(projectId: string, deviceId: string): boolean {
    return this.held.delete(keyOf(projectId, deviceId));
  }

  /** The leases as plain data, for whatever the caller persists. */
  toJSON(): PortLease[] {
    return this.leases();
  }

  /**
   * Restore a registry from saved data. Unreadable data is not thrown at the user: the registry comes back empty with a warning,
   * because a corrupt lease file must not stop the app from starting a board on a fresh port.
   */
  static fromJSON(text: string, options: Omit<PortRegistryOptions, 'leases'> = {}): PortRegistry {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      const registry = new PortRegistry({ ...options, leases: [] });
      registry.warnings.push('The saved port leases could not be read, so every board will be given a fresh port.');
      return registry;
    }
    const leases = Array.isArray(parsed) ? (parsed as PortLease[]).filter((l) => l && typeof l.projectId === 'string' && typeof l.deviceId === 'string' && Number.isInteger(l.port)) : [];
    const registry = new PortRegistry({ ...options, leases });
    if (!Array.isArray(parsed)) registry.warnings.push('The saved port leases were not a list, so every board will be given a fresh port.');
    return registry;
  }
}

function keyOf(projectId: string, deviceId: string): string {
  return `${projectId}\u0000${deviceId}`;
}
