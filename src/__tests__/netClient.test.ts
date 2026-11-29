// Real Wi-Fi mode slice 5 stage C: the renderer-side net client. Pure adapter (no socket of its own):
// fail closed on every path, a late or duplicate reply settles nothing, nothing real is claimed on error.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNetClient } from '../bridge/netClient';

function mk(over: Partial<Parameters<typeof createNetClient>[0]> = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const c = createNetClient({ send: (s) => { sent.push(JSON.parse(s)); }, timeoutMs: 1000, ...over });
  return { c, sent };
}
const b64 = (s: string) => Buffer.from(s).toString('base64');
const reply = (c: ReturnType<typeof mk>['c'], o: Record<string, unknown>) => c.onMessage(JSON.stringify({ type: 'net-result', tRealMs: 5, ...o }));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('netClient', () => {
  it('sends a net frame with a fresh id and resolves a good reply with the decoded body', async () => {
    const { c, sent } = mk();
    const p = c.request('https://api.example.com/x', 'GET');
    expect(sent).toEqual([{ type: 'net', id: 1, url: 'https://api.example.com/x', method: 'GET' }]);
    reply(c, { id: 1, ok: true, status: 200, headers: { a: 'b' }, bodyB64: b64('héllo') });
    expect(await p).toEqual({ ok: true, status: 200, headers: { a: 'b' }, body: 'héllo', tRealMs: 5 });
  });
  it('maps every bridge error code through and keeps the reason', async () => {
    for (const code of ['blocked', 'timeout', 'tls', 'dns', 'no-network', 'revoked'] as const) {
      const { c } = mk();
      const p = c.request('https://a.example/', 'GET');
      reply(c, { id: 1, ok: false, code, reason: 'why' });
      expect(await p).toMatchObject({ ok: false, code, reason: 'why' });
    }
  });
  it('an unknown error code or a malformed ok reply fails closed as no-network', async () => {
    const a = mk(); const pa = a.c.request('https://a.example/', 'GET');
    reply(a.c, { id: 1, ok: false, code: 'weird' });
    expect(await pa).toMatchObject({ ok: false, code: 'no-network' });
    const b = mk(); const pb = b.c.request('https://a.example/', 'GET');
    reply(b.c, { id: 1, ok: true, status: 'x', bodyB64: 5 });
    expect(await pb).toMatchObject({ ok: false, code: 'no-network' });
  });
  it('ignores unknown ids, malformed JSON and non net-result frames', async () => {
    const { c } = mk();
    const p = c.request('https://a.example/', 'GET');
    reply(c, { id: 99, ok: true, status: 200, bodyB64: '' });
    c.onMessage('not json'); c.onMessage(JSON.stringify({ type: 'consent-result', id: 1, decision: 'allow' }));
    reply(c, { id: 1, ok: true, status: 204, headers: {}, bodyB64: '' });
    expect(await p).toMatchObject({ ok: true, status: 204 });
  });
  it('a duplicate reply settles nothing a second time', async () => {
    const { c } = mk();
    const p = c.request('https://a.example/', 'GET');
    reply(c, { id: 1, ok: true, status: 200, headers: {}, bodyB64: b64('one') });
    reply(c, { id: 1, ok: false, code: 'revoked' });
    expect(await p).toMatchObject({ ok: true, body: 'one' });
  });
  it('times out as timeout, and the late reply afterwards is dropped (firmware must never see it)', async () => {
    const { c } = mk();
    const settled: unknown[] = [];
    void c.request('https://a.example/', 'GET').then((r) => settled.push(r));
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toEqual([expect.objectContaining({ ok: false, code: 'timeout' })]);
    reply(c, { id: 1, ok: true, status: 200, headers: {}, bodyB64: b64('late') });
    await vi.advanceTimersByTimeAsync(10);
    expect(settled.length).toBe(1);
  });
  it('close fails every pending request as no-network, and later requests fail at once without sending', async () => {
    const { c, sent } = mk();
    const p1 = c.request('https://a.example/1', 'GET'); const p2 = c.request('https://a.example/2', 'GET');
    c.onClose();
    expect(await p1).toMatchObject({ ok: false, code: 'no-network' });
    expect(await p2).toMatchObject({ ok: false, code: 'no-network' });
    const n = sent.length;
    expect(await c.request('https://a.example/3', 'GET')).toMatchObject({ ok: false, code: 'no-network' });
    expect(sent.length).toBe(n);
  });
  it('a send that throws is no-network and leaves nothing pending', async () => {
    const c = createNetClient({ send: () => { throw new Error('socket gone'); }, timeoutMs: 1000 });
    expect(await c.request('https://a.example/', 'GET')).toMatchObject({ ok: false, code: 'no-network' });
    expect(c.pending()).toBe(0);
  });
  it('caps pending at 8 on the client too: the 9th is blocked without being sent', async () => {
    const { c, sent } = mk();
    for (let i = 0; i < 8; i++) void c.request(`https://a.example/${i}`, 'GET');
    expect(await c.request('https://a.example/9', 'GET')).toMatchObject({ ok: false, code: 'blocked' });
    expect(sent.length).toBe(8);
    expect(c.pending()).toBe(8);
  });
  it('settling clears the deadline timer (no timer left behind per request)', async () => {
    const { c } = mk();
    const p = c.request('https://a.example/', 'GET');
    expect(vi.getTimerCount()).toBe(1);
    reply(c, { id: 1, ok: false, code: 'dns' });
    await p;
    expect(vi.getTimerCount()).toBe(0);
  });
  it('ids never repeat', () => {
    const { c, sent } = mk();
    void c.request('https://a.example/', 'GET'); reply(c, { id: 1, ok: false, code: 'dns' });
    void c.request('https://a.example/', 'GET');
    expect(sent.map((s) => s.id)).toEqual([1, 2]);
  });
});
