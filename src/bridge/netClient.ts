// Real Wi-Fi mode slice 5 stage C: renderer-side client for the bridge's 'net' frames.
// A pure adapter: the caller wires send() to the authenticated bridge WebSocket and feeds incoming text to
// onMessage() / the socket's close to onClose(). It never decides policy (the bridge checks the grant on every
// request); it only fails CLOSED: any doubt resolves as an error code, never as a fake success, and a late or
// duplicate reply settles nothing. Results are real-network results (tRealMs is wall-clock), distinct from the
// simulated engine results.
import type { NetErrorCode } from '../simulation/radio/types';

export type NetClientResult =
  | { ok: true; status: number; headers: Record<string, string>; body: string; tRealMs: number }
  | { ok: false; code: NetErrorCode; reason?: string; tRealMs?: number };

export interface NetClientOptions {
  send: (frame: string) => void;
  timeoutMs?: number; // client-side deadline; default 20000
}
export interface NetClient {
  request(url: string, method: string): Promise<NetClientResult>;
  onMessage(text: string): void;
  onClose(): void;
  pending(): number;
}

export const NET_CLIENT_MAX_PENDING = 8;
const CODES: ReadonlySet<string> = new Set(['blocked', 'timeout', 'tls', 'dns', 'no-network', 'revoked']);

export function createNetClient(opts: NetClientOptions): NetClient {
  const timeoutMs = opts.timeoutMs ?? 20000;
  const waiting = new Map<number, { settle: (r: NetClientResult) => void }>();
  let nextId = 1;
  let closed = false;

  return {
    request(url, method) {
      if (closed) return Promise.resolve({ ok: false, code: 'no-network', reason: 'bridge connection closed' });
      if (waiting.size >= NET_CLIENT_MAX_PENDING) return Promise.resolve({ ok: false, code: 'blocked', reason: 'too many requests pending' });
      const id = nextId++;
      return new Promise<NetClientResult>((resolve) => {
        const timer = setTimeout(() => settle({ ok: false, code: 'timeout', reason: 'no reply from the bridge in time' }), timeoutMs);
        const settle = (r: NetClientResult) => {
          if (!waiting.delete(id)) return; // already settled: a late or duplicate result changes nothing
          clearTimeout(timer);
          resolve(r);
        };
        waiting.set(id, { settle });
        try { opts.send(JSON.stringify({ type: 'net', id, url, method })); }
        catch { settle({ ok: false, code: 'no-network', reason: 'could not send to the bridge' }); }
      });
    },
    onMessage(text) {
      let m: Record<string, unknown>;
      try { m = JSON.parse(text); } catch { return; }
      if (!m || m.type !== 'net-result' || typeof m.id !== 'number') return;
      const w = waiting.get(m.id);
      if (!w) return;
      const tRealMs = typeof m.tRealMs === 'number' ? m.tRealMs : undefined;
      if (m.ok === true) {
        if (typeof m.status !== 'number' || typeof m.bodyB64 !== 'string' || typeof tRealMs !== 'number') { w.settle({ ok: false, code: 'no-network', reason: 'malformed reply' }); return; }
        const headers = m.headers && typeof m.headers === 'object' ? (m.headers as Record<string, string>) : {};
        w.settle({ ok: true, status: m.status, headers, body: Buffer.from(m.bodyB64, 'base64').toString('utf8'), tRealMs });
        return;
      }
      const code = typeof m.code === 'string' && CODES.has(m.code) ? (m.code as NetErrorCode) : 'no-network';
      w.settle({ ok: false, code, reason: typeof m.reason === 'string' ? m.reason : undefined, tRealMs });
    },
    onClose() {
      closed = true;
      for (const w of [...waiting.values()]) w.settle({ ok: false, code: 'no-network', reason: 'bridge connection closed' });
    },
    pending: () => waiting.size,
  };
}
