// @vitest-environment node
// Real Wi-Fi mode, slice 1: grants and limits in main (pure; nothing wired). Design 4.1, 4.5, 4.8.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const { createGrantStore, LIMITS } = createRequire(import.meta.url)('../../desktop/netGrants.cjs');

const R = { projectId: 'p1', boardId: 'b1', runId: 'r1' };
function rig(over: Record<string, unknown> = {}) {
  let t = 1_000_000; const aborted: string[] = [];
  const s = createGrantStore({ now: () => t });
  s.grant({ ...R, origins: ['https://api.example.com', 'https://other.example.com:8443'], ...over });
  const abortFn = (tag: string) => () => { aborted.push(tag); };
  const req = (o: Record<string, unknown> = {}) => s.begin({ ...R, method: 'GET', url: 'https://api.example.com/x', abort: abortFn('a'), ...o });
  return { s, req, aborted, abortFn, tick: (ms: number) => { t += ms; }, now: () => t };
}

describe('grant creation', () => {
  it('requires project, board and run ids and a non-empty valid origin list', () => {
    const s = createGrantStore();
    for (const bad of [{ ...R, projectId: '' }, { ...R, boardId: 5 }, { ...R, runId: 'a b' }, { ...R, runId: undefined }]) expect(() => s.grant({ ...bad, origins: ['https://a.com'] })).toThrow();
    expect(() => s.grant({ ...R, origins: [] })).toThrow(); expect(() => s.grant({ ...R, origins: ['http://a.com'] })).toThrow();
    expect(() => s.grant({ ...R, origins: ['https://a.com'], mutateOrigins: ['https://b.com'] })).toThrow(/also in the allowlist/);
    expect(() => s.grant({ ...R, origins: ['https://a.com'], credentials: 'x' })).toThrow(); expect(() => s.grant({ ...R, origins: ['https://a.com'], credentials: ['x'.repeat(65)] })).toThrow();
  });
  it('describe lists the origins, change origins and credential LABELS only', () => {
    const { s } = rig({ mutateOrigins: ['https://api.example.com'], credentials: ['my key'] });
    expect(s.describe('p1', 'b1', 'r1')).toEqual({ origins: ['https://api.example.com:443', 'https://other.example.com:8443'], mutateOrigins: ['https://api.example.com:443'], credentialLabels: ['my key'] });
    expect(s.describe('p1', 'b1', 'rX')).toBe(null);
  });
});

describe('a grant is bound to project, board and run', () => {
  it('another project, board or run is not covered', () => {
    const { s, req } = rig();
    expect(req().ok).toBe(true);
    for (const o of [{ projectId: 'p2' }, { boardId: 'b2' }, { runId: 'r2' }]) expect(req(o)).toMatchObject({ ok: false, code: 'no-grant' });
    expect(s.has('p1', 'b1', 'r1')).toBe(true); expect(s.has('p1', 'b1', 'r2')).toBe(false);
  });
  it('the request carries no grant data: extra fields claiming a grant are ignored', () => {
    const { req } = rig();
    expect(req({ projectId: 'p9', grants: [{ origins: ['https://evil.com'] }], granted: true, origins: ['https://evil.com'], url: 'https://evil.com/' })).toMatchObject({ ok: false, code: 'no-grant' });
    expect(req({ url: 'https://evil.com/', granted: true, allowAll: true })).toMatchObject({ ok: false, code: 'blocked' });
  });
  it('ids are compared exactly (no prefix or separator confusion)', () => {
    const s = createGrantStore(); s.grant({ projectId: 'a', boardId: 'bc', runId: 'd', origins: ['https://a.com'] });
    expect(s.has('ab', 'c', 'd')).toBe(false); expect(s.has('a', 'b', 'cd')).toBe(false); expect(s.has('a', 'bc', 'd')).toBe(true);
  });
});

describe('admission rules', () => {
  it('GET on a listed origin only; method, header and url rules apply', () => {
    const { req } = rig();
    expect(req({ url: 'https://third.example.com/' })).toMatchObject({ ok: false, code: 'blocked' });
    expect(req({ url: 'https://api.example.com:444/' })).toMatchObject({ ok: false, code: 'blocked' });
    expect(req({ url: 'http://api.example.com/' }).ok).toBe(false);
    expect(req({ headers: { Host: 'x' } })).toMatchObject({ ok: false, code: 'blocked' });
    expect(req({ headers: { Authorization: 'Bearer x' } })).toMatchObject({ ok: false, code: 'blocked' });
    expect(req({ method: 'POST', bodyBytes: 1 })).toMatchObject({ ok: false, code: 'blocked' });
  });
  it('a change grant is per origin', () => {
    const { s, req } = rig({ mutateOrigins: ['https://api.example.com'] });
    expect(req({ method: 'POST', bodyBytes: 5 }).ok).toBe(true);
    expect(req({ method: 'DELETE', url: 'https://other.example.com:8443/x' })).toMatchObject({ ok: false, code: 'blocked' });
    s.revokeAll();
  });
  it('credential headers need a credentials grant AND a label that is part of it', () => {
    const r0 = rig({ credentials: ['k', 'other'] }); const r = { req: (o: Record<string, unknown>) => { r0.tick(1000); const x = r0.req(o); if (x.ok) r0.s.end(x.id); return x; } };
    expect(r.req({ headers: { Authorization: 'Bearer x' }, credentialLabel: 'k' }).ok).toBe(true);
    expect(r.req({ headers: { 'X-Api-Key': 'x' }, credentialLabel: 'other' }).ok).toBe(true);
    for (const label of [undefined, 'K', 'k ', 'nope', '', 5, null, ['k']]) expect(r.req({ headers: { Authorization: 'Bearer x' }, credentialLabel: label }).ok, String(label)).toBe(false);
    expect(r.req({ credentialLabel: 'nope' })).toMatchObject({ ok: false, code: 'blocked' }); // a label that is not granted is refused even with no credential header
    expect(r.req({ credentialLabel: 'k' }).ok).toBe(true); // a granted label with no credential header is harmless
  });
  it('an empty credentials list is refused at grant time and never authorizes Authorization or X-Api-Key', () => {
    const s = createGrantStore(); expect(() => s.grant({ ...R, origins: ['https://api.example.com'], credentials: [] })).toThrow(/credential labels/);
    expect(s.has('p1', 'b1', 'r1')).toBe(false);
    for (const h of [{ Authorization: 'Bearer x' }, { 'X-Api-Key': 'x' }]) {
      const none = rig(); expect(none.req({ headers: h, credentialLabel: 'k' }).ok).toBe(false); expect(none.req({ headers: h }).ok).toBe(false); // no credentials grant (null)
    }
  });
  it('credential labels must be 1..8 distinct non-empty strings of at most 64 characters', () => {
    const s = createGrantStore();
    for (const c of [[], ['a', 'a'], [''], Array.from({ length: 9 }, (_, i) => `l${i}`), ['x'.repeat(65)], [5], 'k']) expect(() => s.grant({ ...R, origins: ['https://a.com'], credentials: c as never }), JSON.stringify(c)).toThrow();
    expect(() => s.grant({ ...R, origins: ['https://a.com'], credentials: Array.from({ length: 8 }, (_, i) => `l${i}`) })).not.toThrow();
    expect(() => s.grant({ ...R, origins: ['https://a.com'], credentials: ['x'.repeat(64)] })).not.toThrow();
  });
  it('returns the canonical request and ids are unique', () => {
    const { req } = rig();
    const a = req({ headers: { Accept: 'a' } }); const b = req({ headers: { Accept: 'a' } });
    expect(a).toMatchObject({ ok: true, method: 'GET', headers: { accept: 'a' }, deadlineMs: 10_000 }); expect(a.id).not.toBe(b.id);
  });
  it('body: 256 KiB passes, one more byte fails, negatives and non-integers fail, a GET never has a body', () => {
    const { req } = rig({ mutateOrigins: ['https://api.example.com'] });
    expect(req({ method: 'POST', bodyBytes: LIMITS.requestBodyBytes }).ok).toBe(true);
    expect(req({ method: 'POST', bodyBytes: LIMITS.requestBodyBytes + 1 })).toMatchObject({ ok: false, code: 'too-large' });
    for (const n of [-1, 1.5, NaN, '5']) expect(req({ method: 'POST', bodyBytes: n }).ok, String(n)).toBe(false);
    expect(req({ bodyBytes: 1 }).ok).toBe(false);
  });
  it('an abort callback is required', () => { const { s } = rig(); expect(s.begin({ ...R, method: 'GET', url: 'https://api.example.com/' })).toMatchObject({ ok: false, code: 'bad-request' }); });
});

describe('concurrency limits (4 active globally, 2 per board)', () => {
  it('a third request for one board is refused until one ends', () => {
    const { s, req } = rig();
    const a = req(); const b = req();
    expect(req()).toMatchObject({ ok: false, code: 'busy' });
    s.end(a.id); expect(req().ok).toBe(true); s.end(b.id);
  });
  it('the global cap is 4 across boards and projects', () => {
    const { s, req, tick, abortFn } = rig();
    s.grant({ projectId: 'p1', boardId: 'b2', runId: 'r1', origins: ['https://api.example.com'] });
    s.grant({ projectId: 'p2', boardId: 'b1', runId: 'r1', origins: ['https://api.example.com'] });
    const ids = [req(), req(), s.begin({ projectId: 'p1', boardId: 'b2', runId: 'r1', method: 'GET', url: 'https://api.example.com/', abort: abortFn('x') }), s.begin({ projectId: 'p2', boardId: 'b1', runId: 'r1', method: 'GET', url: 'https://api.example.com/', abort: abortFn('y') })];
    expect(ids.every((i) => i.ok)).toBe(true); expect(s.activeCount()).toBe(4);
    expect(s.begin({ projectId: 'p2', boardId: 'b1', runId: 'r1', method: 'GET', url: 'https://api.example.com/', abort: abortFn('z') })).toMatchObject({ ok: false, code: 'busy' });
    s.end(ids[0].id); tick(0); expect(s.activeCount()).toBe(3);
  });
  it('end() of an unknown id is harmless and a refused request is never counted active', () => {
    const { s, req } = rig(); s.end(999); req({ url: 'https://evil.com/' }); expect(s.activeCount()).toBe(0);
  });
});

describe('rate limit: 60 per minute per project, burst 10, not reset by a new run', () => {
  const drain = (r: ReturnType<typeof rig>, n: number) => { const out = []; for (let i = 0; i < n; i++) { const x = r.req(); out.push(x); if (x.ok) r.s.end(x.id); } return out; };
  it('burst of 10 passes, the 11th is refused with code rate', () => {
    const r = rig(); const out = drain(r, 11);
    expect(out.slice(0, 10).every((x) => x.ok)).toBe(true); expect(out[10]).toMatchObject({ ok: false, code: 'rate' });
  });
  it('refills at one per second and never above the burst', () => {
    const r = rig(); drain(r, 10);
    r.tick(999); expect(r.req()).toMatchObject({ ok: false, code: 'rate' });
    r.tick(1); const a = r.req(); expect(a.ok).toBe(true); r.s.end(a.id);
    expect(r.req().ok).toBe(false);
    r.tick(60 * 60_000); const out = drain(r, 11); expect(out.filter((x) => x.ok).length).toBe(10);
  });
  it('a refused (blocked) request does not use budget', () => {
    const r = rig(); for (let i = 0; i < 30; i++) r.req({ url: 'https://evil.com/' });
    expect(drain(r, 10).every((x) => x.ok)).toBe(true);
  });
  it('a NEW RUN of the same project does not get a fresh budget; another project has its own', () => {
    const r = rig(); drain(r, 10);
    r.s.revokeRun('p1', 'b1', 'r1'); r.s.grant({ projectId: 'p1', boardId: 'b1', runId: 'r2', origins: ['https://api.example.com'] });
    expect(r.s.begin({ projectId: 'p1', boardId: 'b1', runId: 'r2', method: 'GET', url: 'https://api.example.com/', abort: r.abortFn('n') })).toMatchObject({ ok: false, code: 'rate' });
    r.s.revokeProject('p1'); r.s.grant({ projectId: 'p1', boardId: 'b9', runId: 'r3', origins: ['https://api.example.com'] });
    expect(r.s.begin({ projectId: 'p1', boardId: 'b9', runId: 'r3', method: 'GET', url: 'https://api.example.com/', abort: r.abortFn('n') })).toMatchObject({ ok: false, code: 'rate' }); // revoke + regrant does not reset it either
    r.s.grant({ projectId: 'p2', boardId: 'b1', runId: 'r1', origins: ['https://api.example.com'] });
    expect(r.s.begin({ projectId: 'p2', boardId: 'b1', runId: 'r1', method: 'GET', url: 'https://api.example.com/', abort: r.abortFn('n') }).ok).toBe(true);
  });
  it('a clock that goes backwards never adds tokens', () => {
    const r = rig(); drain(r, 10); r.tick(-5 * 60_000); expect(r.req().ok).toBe(false);
    r.tick(5 * 60_000); expect(r.req().ok, 'going back and forward must not refill the bucket').toBe(false);
  });
});

describe('revocation aborts everything it covers', () => {
  function two() {
    const r = rig(); r.s.grant({ projectId: 'p1', boardId: 'b2', runId: 'r1', origins: ['https://api.example.com'] }); r.s.grant({ projectId: 'p2', boardId: 'b1', runId: 'r1', origins: ['https://api.example.com'] });
    const a = r.req({ abort: r.abortFn('p1b1') });
    const b = r.s.begin({ projectId: 'p1', boardId: 'b2', runId: 'r1', method: 'GET', url: 'https://api.example.com/', abort: r.abortFn('p1b2') });
    const c = r.s.begin({ projectId: 'p2', boardId: 'b1', runId: 'r1', method: 'GET', url: 'https://api.example.com/', abort: r.abortFn('p2b1') });
    return { r, a, b, c };
  }
  it('revokeRun aborts only that run and removes its grant', () => {
    const { r } = two(); r.s.revokeRun('p1', 'b1', 'r1');
    expect(r.aborted).toEqual(['p1b1']); expect(r.s.has('p1', 'b1', 'r1')).toBe(false); expect(r.s.has('p1', 'b2', 'r1')).toBe(true); expect(r.s.activeCount()).toBe(2);
    expect(r.req()).toMatchObject({ ok: false, code: 'no-grant' });
  });
  it('revokeProject aborts every board of the project and nothing else', () => {
    const { r } = two(); r.s.revokeProject('p1'); expect(r.aborted.sort()).toEqual(['p1b1', 'p1b2']); expect(r.s.has('p2', 'b1', 'r1')).toBe(true); expect(r.s.activeCount()).toBe(1);
  });
  it('revokeAll aborts all, clears all grants and tells listeners', () => {
    const { r } = two(); const seen: unknown[] = []; r.s.onRevoke((i: unknown) => seen.push(i)); r.s.revokeAll();
    expect(r.aborted.sort()).toEqual(['p1b1', 'p1b2', 'p2b1']); expect(r.s.activeCount()).toBe(0); expect(r.s.has('p2', 'b1', 'r1')).toBe(false); expect(seen).toEqual([{ all: true, aborted: 3 }]);
  });
  it('a throwing abort callback or listener never stops the revoke', () => {
    const r = rig(); r.s.begin({ ...R, method: 'GET', url: 'https://api.example.com/', abort: () => { throw new Error('boom'); } }); r.req({ abort: r.abortFn('ok') });
    r.s.onRevoke(() => { throw new Error('listener'); }); const seen: unknown[] = []; r.s.onRevoke((i: unknown) => seen.push(i));
    r.s.revokeAll(); expect(r.aborted).toEqual(['ok']); expect(r.s.activeCount()).toBe(0); expect(seen.length).toBe(1);
  });
  it('an aborted request id is no longer active and a revoke with nothing to revoke tells nobody', () => {
    const r = rig(); const seen: unknown[] = []; r.s.onRevoke((i: unknown) => seen.push(i)); r.s.revokeRun('x', 'y', 'z'); r.s.revokeProject('nope'); const e = createGrantStore(); e.onRevoke((i: unknown) => seen.push(i)); e.revokeAll(); expect(seen).toEqual([]);
  });
});

describe('window hidden for more than 5 minutes revokes everything', () => {
  it('exactly 5 minutes keeps the grant; one millisecond more revokes and aborts', () => {
    const r = rig(); r.req({ abort: r.abortFn('a') }); r.s.setHidden(true);
    r.tick(LIMITS.hiddenRevokeMs); expect(r.s.sweep()).toBe(false); expect(r.s.has('p1', 'b1', 'r1')).toBe(true);
    r.tick(1); expect(r.s.sweep()).toBe(true); expect(r.s.has('p1', 'b1', 'r1')).toBe(false); expect(r.aborted).toEqual(['a']);
  });
  it('showing the window again resets the timer; showing it too late still revokes', () => {
    const r = rig(); r.s.setHidden(true); r.tick(4 * 60_000); r.s.setHidden(false); r.tick(4 * 60_000); expect(r.s.sweep()).toBe(false); expect(r.s.has('p1', 'b1', 'r1')).toBe(true);
    r.s.setHidden(true); r.tick(LIMITS.hiddenRevokeMs + 1); r.s.setHidden(false); expect(r.s.has('p1', 'b1', 'r1')).toBe(false); // no sweep ran in between
  });
  it('hiding twice does not restart the timer; a request while hidden too long is refused and revokes', () => {
    const r = rig(); r.s.setHidden(true); r.tick(3 * 60_000); r.s.setHidden(true); r.tick(2 * 60_000 + 1);
    expect(r.req()).toMatchObject({ ok: false, code: 'no-grant' }); expect(r.s.has('p1', 'b1', 'r1')).toBe(false);
  });
  it('a grant made while the window stays hidden past the limit is revoked on first use', () => {
    const r = rig(); r.s.setHidden(true); r.tick(LIMITS.hiddenRevokeMs + 1); r.s.sweep();
    r.s.grant({ projectId: 'p5', boardId: 'b', runId: 'r', origins: ['https://api.example.com'] });
    expect(r.s.begin({ projectId: 'p5', boardId: 'b', runId: 'r', method: 'GET', url: 'https://api.example.com/', abort: r.abortFn('q') })).toMatchObject({ ok: false, code: 'no-grant' });
  });
});

describe('limit constants are the design numbers', () => {
  it('match design 4.5', () => expect(LIMITS).toEqual({ activeGlobal: 4, activePerBoard: 2, perMinutePerProject: 60, burstPerProject: 10, requestBodyBytes: 262144, responseBytes: 1048576, requestMs: 10000, hiddenRevokeMs: 300000, maxRedirects: 3 }));
});
