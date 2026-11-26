// Glue between the host requester and the worker: the requester's requests go out as `debug-snap` messages, and the worker's
// `debug` replies come back through handleWorkerMessage. Anything else the worker posts is ignored here.
import { createDebugRequester, type DebugRequester, type DebugRequesterDeps } from './debugRequester';

export interface DebugLinkDeps extends Omit<DebugRequesterDeps, 'send'> { postToWorker: (m: { cmd: 'debug-snap'; seq: number; core: number }) => void }
export interface DebugLink { requester: DebugRequester; handleWorkerMessage(m: unknown): void }

export function createDebugLink(d: DebugLinkDeps): DebugLink {
  const requester = createDebugRequester({ ...d, send: d.postToWorker });
  return {
    requester,
    handleWorkerMessage(m) {
      try {
        if (typeof m !== 'object' || m === null) return;
        const o = m as Record<string, unknown>;
        if (o.t !== 'debug' || typeof o.seq !== 'number') return;
        requester.onReply(o.seq, o.raw);
      } catch { /* a bad message never throws out of the link */ }
    },
  };
}
