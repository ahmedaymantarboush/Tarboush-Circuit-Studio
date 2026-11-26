// @vitest-environment node
// Real Wi-Fi mode, slice 1: native consent (dialog injected; nothing wired). Design 4.1 and 5.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const { normalizeRequest, buildConsentSpec, createConsentService } = req('../../desktop/netConsent.cjs');
const { createGrantStore } = req('../../desktop/netGrants.cjs');

const IDS = { projectId: 'p1', boardId: 'b1', runId: 'r1' };
const REQ = { origins: ['https://API.example.com', 'mqtts://b.example.com:8883'] };
function rig(answer: unknown = { response: 0 }, over: Record<string, unknown> = {}) {
  let t = 1000;
  const store = createGrantStore({ now: () => t }); const shown: Array<{ win: unknown; opts: any }> = []; let release: (() => void) | null = null;
  const dialog = { showMessageBox: (win: unknown, opts: unknown) => { shown.push({ win, opts }); return typeof answer === 'function' ? (answer as any)() : Promise.resolve(answer); } };
  const svc = createConsentService({ dialog, store, now: () => t, ...over });
  return { store, shown, svc, ask: (o: Record<string, unknown> = {}) => svc.request({ win: 'W', ids: IDS, request: REQ, ...o }), tick: (ms: number) => { t += ms; }, release: () => release?.(), setRelease: (f: () => void) => { release = f; } };
}

describe('normalizeRequest', () => {
  it('returns canonical origins', () => expect(normalizeRequest(REQ)).toEqual({ origins: ['https://api.example.com:443', 'mqtts://b.example.com:8883'], mutateOrigins: [], credentials: null }));
  it('refuses bad input before any dialog', () => {
    for (const r of [{ origins: [] }, { origins: 'https://a.com' }, { origins: Array.from({ length: 9 }, (_, i) => `https://a${i}.com`) }, { origins: ['http://a.com'] }, { origins: ['https://a.com/x'] }, { origins: ['https://u@a.com'] }, { origins: ['https://a.com'], mutateOrigins: ['https://b.com'] }, { origins: ['https://a.com'], credentials: [''] }, { origins: ['https://a.com'], credentials: [] }, { origins: ['https://a.com'], credentials: ['a', 'a'] }, { origins: ['https://a.com'], credentials: ['x'.repeat(65)] }, { origins: ['https://a.com'], credentials: ['a\n', 'a\r'] }, { origins: ['https://a.com'], credentials: 'k' }, { origins: ['https://a.com'], credentials: Array(9).fill('k') }, { origins: ['https://10.0.0.1'] }])
      expect(() => normalizeRequest(r), JSON.stringify(r)).toThrow();
    expect(() => normalizeRequest({ origins: Array.from({ length: 8 }, (_, i) => `https://a${i}.com`) })).not.toThrow();
  });
  it('de-duplicates change origins and strips control and bidi characters from credential labels', () => {
    const n = normalizeRequest({ origins: ['https://a.com'], mutateOrigins: ['https://a.com', 'https://A.com:443'], credentials: ['k\u202eey\n'] });
    expect(n.mutateOrigins).toEqual(['https://a.com:443']); expect(n.credentials).toEqual(['k?ey?']);
  });
});

describe('buildConsentSpec', () => {
  it('names the exact origins with ports, the methods, the credentials and the real-world effect, in English', () => {
    const s = buildConsentSpec(normalizeRequest({ ...REQ, mutateOrigins: ['https://api.example.com'], credentials: ['my key'] }));
    for (const part of ['https://api.example.com:443', 'mqtts://b.example.com:8883', 'GET only', 'Also allow changes (POST, PUT, DELETE, MQTT publish) for https://api.example.com:443', 'my key', 'sends real requests', 'Even a GET can have effects', 'not an OS sandbox', 'has not been checked on this system']) expect(s.detail).toContain(part);
    expect(s.detail).not.toMatch(/\bsandboxed\b(?! )/);
  });
  it('GET-only and no credentials say so', () => { const d = buildConsentSpec(normalizeRequest(REQ)).detail; expect(d).toContain('Methods: GET only.'); expect(d).toContain('Credentials: none.'); expect(d).not.toContain('POST'); });
  it('Arabic text is available and an unknown language falls back to English', () => {
    expect(buildConsentSpec(normalizeRequest(REQ), 'ar').detail).toContain('بيانات الدخول: مفيش');
    expect(buildConsentSpec(normalizeRequest(REQ), 'xx').detail).toContain('Credentials: none');
  });
  it('Cancel is the default and the cancel button; Allow is index 0; no raw renderer strings are shown', () => {
    const s = buildConsentSpec(normalizeRequest(REQ));
    expect(s.buttons).toEqual(['Allow', 'Cancel']); expect(s.defaultId).toBe(1); expect(s.cancelId).toBe(1); expect(s.allowIndex).toBe(0);
    expect(s.detail).not.toContain('API.example.com');
  });
});

describe('createConsentService', () => {
  it('Allow creates exactly the grant the dialog showed, bound to the ids from main', async () => {
    const r = rig(); const out = await r.ask();
    expect(out).toMatchObject({ granted: true, describe: { origins: ['https://api.example.com:443', 'mqtts://b.example.com:8883'], mutateOrigins: [], credentialLabels: [] } });
    expect(r.store.has('p1', 'b1', 'r1')).toBe(true); expect(r.store.has('p1', 'b1', 'r2')).toBe(false);
    expect(r.shown.length).toBe(1); expect(r.shown[0].win).toBe('W'); expect(r.shown[0].opts.allowIndex).toBeUndefined(); expect(r.shown[0].opts.defaultId).toBe(1);
  });
  it('change origins and credential labels the user saw are exactly what is granted', async () => {
    const r = rig(); const out = await r.ask({ request: { ...REQ, mutateOrigins: ['https://api.example.com'], credentials: ['my key'] } });
    expect(out.describe).toEqual({ origins: ['https://api.example.com:443', 'mqtts://b.example.com:8883'], mutateOrigins: ['https://api.example.com:443'], credentialLabels: ['my key'] });
  });
  it('Cancel, closing the dialog, and any other answer create no grant', async () => {
    for (const a of [{ response: 1 }, { response: 2 }, { response: -1 }, {}, null, () => undefined, 'x', { response: '0' }, { response: false }]) {
      const r = rig(a); const out = await r.ask(); expect(out.granted, String(a)).toBe(false); expect(r.store.has('p1', 'b1', 'r1')).toBe(false);
    }
  });
  it('a dialog error creates no grant', async () => {
    const r = rig(() => Promise.reject(new Error('x'))); expect((await r.ask()).granted).toBe(false); expect(r.store.has('p1', 'b1', 'r1')).toBe(false);
    const r2 = rig(() => { throw new Error('sync'); }); expect((await r2.ask()).granted).toBe(false);
  });
  it('invalid requests never open a dialog', async () => {
    const r = rig(); expect((await r.ask({ request: { origins: ['http://a.com'] } })).granted).toBe(false); expect(r.shown.length).toBe(0);
    for (const ids of [undefined, {}, { projectId: 'p', boardId: 'b' }, { projectId: 'p', boardId: 'b', runId: 'a b' }, { projectId: 5, boardId: 'b', runId: 'r' }]) expect((await r.ask({ ids })).granted).toBe(false);
    expect(r.shown.length).toBe(0);
  });
  it('only one dialog at a time, and the flag clears afterwards', async () => {
    let resolve!: (v: unknown) => void; const r = rig(() => new Promise((res) => { resolve = res; }), { maxPerMinute: 50 });
    const first = r.ask(); const second = await r.ask(); expect(second).toMatchObject({ granted: false, reason: 'a consent dialog is already open' }); expect(r.shown.length).toBe(1);
    resolve({ response: 1 }); await first; const third = r.ask(); resolve({ response: 1 }); expect((await third).reason).not.toBe('a consent dialog is already open');
  });
  it('at most 5 dialogs per minute, and the window slides', async () => {
    const r = rig({ response: 1 });
    for (let i = 0; i < 5; i++) expect((await r.ask()).reason).toBe('the user did not allow');
    expect((await r.ask()).reason).toBe('too many consent requests'); expect(r.shown.length).toBe(5);
    r.tick(60_001); expect((await r.ask()).reason).toBe('the user did not allow');
  });
  it('invalid requests do not use the per-minute budget', async () => {
    const r = rig({ response: 1 }); for (let i = 0; i < 20; i++) await r.ask({ request: { origins: [] } });
    expect((await r.ask()).reason).toBe('the user did not allow');
  });
});

describe('a pending dialog cannot resurrect a revoked session (Security repro on 1d9f34d0)', () => {
  function deferred() {
    let resolve!: (v: unknown) => void;
    const r = rig(() => new Promise((res) => { resolve = res; }), { maxPerMinute: 50 });
    return { r, answer: (v: unknown) => resolve(v) };
  }
  const cases: Array<[string, (r: ReturnType<typeof rig>) => void]> = [
    ['revokeRun of the same run', (r) => r.store.revokeRun('p1', 'b1', 'r1')],
    ['revokeProject of the same project', (r) => r.store.revokeProject('p1')],
    ['revokeAll', (r) => r.store.revokeAll()],
    ['hidden window past 5 minutes (sweep)', (r) => { r.store.setHidden(true); r.tick(0); }],
  ];
  for (const [label, revoke] of cases.slice(0, 3)) {
    it(`Allow after ${label} while the dialog was open grants nothing`, async () => {
      const { r, answer } = deferred(); const pendingAsk = r.ask(); revoke(r); answer({ response: 0 });
      const out = await pendingAsk; expect(out.granted).toBe(false); expect(out.reason).toMatch(/revoked|stopped|closed/); expect(r.store.has('p1', 'b1', 'r1')).toBe(false);
    });
  }
  it('a revoke of a DIFFERENT run or project does not cancel the pending request', async () => {
    const { r, answer } = deferred(); const pendingAsk = r.ask(); r.store.revokeRun('p1', 'b1', 'r2'); r.store.revokeRun('p1', 'b2', 'r1'); r.store.revokeProject('p2'); answer({ response: 0 });
    expect((await pendingAsk).granted).toBe(true); expect(r.store.has('p1', 'b1', 'r1')).toBe(true);
  });
  it('a revoke BEFORE the request starts does not block a fresh request', async () => {
    const r = rig(); r.store.revokeRun('p1', 'b1', 'r1'); r.store.revokeAll(); expect((await r.ask()).granted).toBe(true);
  });
  it('the hidden-window sweep that revokes everything also cancels a pending request', async () => {
    const { r, answer } = deferred(); const pendingAsk = r.ask(); r.store.setHidden(true); r.tick(5 * 60_000 + 1); r.store.sweep(); answer({ response: 0 });
    expect((await pendingAsk).granted).toBe(false); expect(r.store.has('p1', 'b1', 'r1')).toBe(false);
  });
  it('a stale ticket cannot grant even when called directly', () => {
    const s = createGrantStore(); const t = s.ticket(IDS); s.revokeRun('p1', 'b1', 'r1');
    expect(s.grantIfCurrent(t, { ...IDS, origins: ['https://a.com'] })).toBe(false); expect(s.has('p1', 'b1', 'r1')).toBe(false);
    const t2 = s.ticket(IDS); expect(s.grantIfCurrent(t2, { ...IDS, origins: ['https://a.com'] })).toBe(true);
  });
  it('a revoke that happens while the dialog is open and a new run that starts do not mix: the old ticket never grants the new run', async () => {
    const { r, answer } = deferred(); const pendingAsk = r.ask(); r.store.revokeAll(); r.store.grant({ projectId: 'p1', boardId: 'b1', runId: 'r1', origins: ['https://other.example.com'] }); answer({ response: 0 });
    expect((await pendingAsk).granted).toBe(false); expect(r.store.describe('p1', 'b1', 'r1')?.origins).toEqual(['https://other.example.com:443']);
  });
});
