// Host side of the debug snapshot: at most ONE request outstanding, a timeout, and every other reply dropped.
// Sequence numbers only go up. A snapshot is never answered with an older value: the result is fresh, or "unavailable".
import { checkDebugReply, type DebugArch, type DebugReplyCheck } from './debugReply';

export interface DebugRequesterDeps {
  send: (m: { cmd: 'debug-snap'; seq: number; core: number }) => void;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (h: unknown) => void;
  timeoutMs: number;
  arch: DebugArch;
  coreCount: number;
}
export interface DebugRequester {
  request(core: number): Promise<DebugReplyCheck>;
  /** Returns true only when the reply answered the outstanding request. Every other reply is dropped (false). */
  onReply(seq: number, raw: unknown): boolean;
  dispose(): void;
}

export function createDebugRequester(d: DebugRequesterDeps): DebugRequester {
  let seq = 0; let disposed = false;
  let pending: { seq: number; core: 0 | 1; timer: unknown; done: (r: DebugReplyCheck) => void } | null = null;
  const no = (reason: string): DebugReplyCheck => ({ ok: false, reason });
  const finish = (r: DebugReplyCheck): void => {
    const p = pending; if (!p) return;
    pending = null;
    try { d.clearTimer(p.timer); } catch { /* the result still goes out */ }
    p.done(r);
  };
  return {
    request(core) {
      if (disposed) return Promise.resolve(no('disposed'));
      if (pending) return Promise.resolve(no('busy'));
      if (core !== 0 && core !== 1) return Promise.resolve(no('core must be 0 or 1'));
      if (!Number.isInteger(d.coreCount) || d.coreCount < 1 || d.coreCount > 2 || core >= d.coreCount) return Promise.resolve(no('that core does not exist on this chip'));
      return new Promise<DebugReplyCheck>((resolve) => {
        const mySeq = ++seq;
        pending = { seq: mySeq, core, timer: undefined, done: resolve };
        try {
          pending.timer = d.setTimer(() => { if (pending && pending.seq === mySeq) finish(no('timeout')); }, d.timeoutMs);
          d.send({ cmd: 'debug-snap', seq: mySeq, core });
        } catch { finish(no('could not send the request')); }
      });
    },
    onReply(s, raw) {
      if (disposed || !pending || s !== pending.seq) return false;
      const core = pending.core;
      finish(checkDebugReply(raw, { arch: d.arch, core, coreCount: d.coreCount }));
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      finish(no('disposed'));
    },
  };
}
