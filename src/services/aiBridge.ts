// Typed wrapper over window.tarboushDesktop.ai plus a fetch-like adapter. The key can be saved or cleared but never
// read back. Requests go to the main process, which checks the address, adds the key and returns status + body.
import type { Reply, TokenStatus } from './githubBridge';

export interface ProxyRequest { provider: 'gemini' | 'openai-compat'; baseUrl?: string; url: string; method: 'GET' | 'POST'; body?: string; requestId: string }
export interface DesktopAi {
  status(provider: string): Promise<Reply<TokenStatus>>;
  saveKey(provider: string, key: string, baseUrl?: string): Promise<Reply<TokenStatus>>;
  clearKey(provider: string): Promise<Reply<TokenStatus>>;
  request(p: ProxyRequest): Promise<Reply<{ status: number; body: string }>>;
  cancel(requestId: string): Promise<Reply<null>>;
}

export function getDesktopAi(): DesktopAi | null {
  const d = (typeof window === 'undefined' ? undefined : (window as unknown as { tarboushDesktop?: { ai?: DesktopAi } }).tarboushDesktop);
  return d?.ai ?? null;
}

let counter = 0;
const newId = () => `r${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** fetch() that goes through the main process. Client headers are dropped on purpose: main sets the auth header. */
export function desktopFetch(ai: DesktopAi, provider: ProxyRequest['provider'], baseUrl?: string): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') throw new Error('Method not supported.');
    const signal = init?.signal ?? undefined;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const requestId = newId();
    const req: ProxyRequest = { provider, url, method, requestId, ...(baseUrl ? { baseUrl } : {}), ...(method === 'POST' ? { body: typeof init?.body === 'string' ? init.body : '' } : {}) };
    const pending = ai.request(req);
    const aborted = new Promise<never>((_, rej) => {
      signal?.addEventListener('abort', () => { void ai.cancel(requestId); rej(new DOMException('Aborted', 'AbortError')); }, { once: true });
    });
    const r = await (signal ? Promise.race([pending, aborted]) : pending);
    if (!r.ok) return new Response(JSON.stringify({ error: { message: r.error.message } }), { status: 502, headers: { 'content-type': 'application/json' } });
    return new Response(r.data.body, { status: r.data.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
