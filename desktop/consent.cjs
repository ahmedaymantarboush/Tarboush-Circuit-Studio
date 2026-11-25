// Per-kind, single-use consent for host devices, owned by the Electron main process.
// A grant is created only after the user confirms in a native dialog (see hostMedia.cjs). One grant covers exactly one
// kind ('video', 'audio' or 'speaker', never a mix) and one permission request. After that request the stream is "live" and must
// keep sending heartbeats; if they stop, the consent is revoked. Kept free of `electron` imports so it can be unit-tested.

const KINDS = new Set(['video', 'audio', 'speaker']);

function createConsentStore({ now = Date.now, grantTtlMs = 30_000, heartbeatTimeoutMs = 5_000 } = {}) {
  /** @type {Map<string, {partId: string, deviceId: string, kind: string, grantedAt: number}>} pending, one per kind */
  const pending = new Map();
  /** @type {Map<string, {partId: string, deviceId: string, kind: string, lastBeat: number}>} live, keyed partId|kind */
  const live = new Map();
  const listeners = [];
  const liveKey = (partId, kind) => `${partId}|${kind}`;
  const pendingValid = (kind) => {
    const g = pending.get(kind);
    if (!g) return null;
    if (now() - g.grantedAt > grantTtlMs) { pending.delete(kind); return null; }
    return g;
  };
  const emitRevoke = (entry) => { for (const l of listeners) l({ partId: entry.partId, deviceId: entry.deviceId, kind: entry.kind }); };

  return {
    grant(g) {
      if (!g || typeof g !== 'object') throw new Error('grant: object required');
      const { partId, deviceId, kind } = g;
      if (!KINDS.has(kind)) throw new Error('grant: kind must be exactly "video", "audio" or "speaker"');
      if (typeof partId !== 'string' || !partId) throw new Error('grant: partId required');
      if (typeof deviceId !== 'string' || !deviceId) throw new Error('grant: deviceId required');
      pending.set(kind, { partId, deviceId, kind, grantedAt: now() });
    },
    /** Consume the pending grant for this kind (one permission request). Returns it, or null. */
    take(kind) {
      const g = pendingValid(kind);
      if (!g) return null;
      pending.delete(kind);
      live.set(liveKey(g.partId, g.kind), { partId: g.partId, deviceId: g.deviceId, kind: g.kind, lastBeat: now() });
      return { partId: g.partId, deviceId: g.deviceId, kind: g.kind };
    },
    /** For permission checks (which do not consume): is there a pending grant or a live stream of this kind? */
    allows(kind) {
      if (pendingValid(kind)) return true;
      for (const e of live.values()) if (e.kind === kind) return true;
      return false;
    },
    isLive(partId, kind) { return live.has(liveKey(partId, kind)); },
    beat(partId, kind) {
      const e = live.get(liveKey(partId, kind));
      if (!e) return false;
      e.lastBeat = now();
      return true;
    },
    /** Revoke live streams whose heartbeat is older than the timeout. Returns what was revoked. */
    sweep() {
      const out = [];
      for (const [k, e] of live) {
        if (now() - e.lastBeat > heartbeatTimeoutMs) {
          live.delete(k);
          const r = { partId: e.partId, deviceId: e.deviceId, kind: e.kind };
          out.push(r);
          emitRevoke(r);
        }
      }
      return out;
    },
    revoke(partId, kind) {
      const e = live.get(liveKey(partId, kind));
      if (e) { live.delete(liveKey(partId, kind)); emitRevoke(e); }
      const p = pending.get(kind);
      if (p && p.partId === partId) pending.delete(kind);
    },
    revokeAll() {
      for (const e of [...live.values()]) emitRevoke(e);
      live.clear();
      pending.clear();
    },
    onRevoke(fn) { listeners.push(fn); },
  };
}

module.exports = { createConsentStore, KINDS };
