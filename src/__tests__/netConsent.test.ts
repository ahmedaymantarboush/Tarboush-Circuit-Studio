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
  const store = createGrantStore(); const shown: Array<{ win: unknown; opts: any }> = []; let release: (() => void) | null = null;
  const dialog = { showMessageBox: (win: unknown, opts: unknown) => { shown.push({ win, opts }); return typeof answer === 'function' ? (answer as any)() : Promise.resolve(answer); } };
  let t = 1000;
  const svc = createConsentService({ dialog, store, now: () => t, ...over });
  return { store, shown, svc, ask: (o: Record<string, unknown> = {}) => svc.request({ win: 'W', ids: IDS, request: REQ, ...o }), tick: (ms: number) => { t += ms; }, release: () => release?.(), setRelease: (f: () => void) => { release = f; } };
}

describe('normalizeRequest', () => {
  it('returns canonical origins', () => expect(normalizeRequest(REQ)).toEqual({ origins: ['https://api.example.com:443', 'mqtts://b.example.com:8883'], mutateOrigins: [], credentials: null }));
  it('refuses bad input before any dialog', () => {
    for (const r of [{ origins: [] }, { origins: 'https://a.com' }, { origins: Array.from({ length: 9 }, (_, i) => `https://a${i}.com`) }, { origins: ['http://a.com'] }, { origins: ['https://a.com/x'] }, { origins: ['https://u@a.com'] }, { origins: ['https://a.com'], mutateOrigins: ['https://b.com'] }, { origins: ['https://a.com'], credentials: [''] }, { origins: ['https://a.com'], credentials: 'k' }, { origins: ['https://a.com'], credentials: Array(9).fill('k') }, { origins: ['https://10.0.0.1'] }])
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
