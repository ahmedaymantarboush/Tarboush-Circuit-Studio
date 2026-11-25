// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const sec = require_('../../desktop/security.cjs');
const { startLocalServer } = require_('../../desktop/localServer.cjs');
const { createConsentStore } = require_('../../desktop/consent.cjs');
const read = (p: string) => fs.readFileSync(path.resolve(p), 'utf8');

describe('Electron window settings (static check of desktop/main.cjs)', () => {
  const main = read('desktop/main.cjs');
  it('runs the renderer sandboxed with isolation and no node integration', () => {
    expect(main).toMatch(/sandbox:\s*true/);
    expect(main).not.toMatch(/sandbox:\s*false/);
    expect(main).toMatch(/contextIsolation:\s*true/);
    expect(main).toMatch(/nodeIntegration:\s*false/);
    expect(main).toMatch(/webSecurity:\s*true/);
    expect(main).toMatch(/allowRunningInsecureContent:\s*false/);
  });
  it('installs the permission, navigation and window hardening', () => {
    expect(main).toContain('hardenSession(');
    expect(main).toContain("'web-contents-created'");
    expect(main).toContain('hardenWebContents(');
  });
  it('preload only requires electron (so sandbox:true is safe)', () => {
    const requires = [...read('desktop/preload.cjs').matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
    expect(requires).toEqual(['electron']);
  });
  it('security.cjs ships in the packaged app', () => {
    const files: string[] = JSON.parse(read('desktop/package.json')).build.files;
    expect(files).toContain('security.cjs');
    expect(files).toContain('localServer.cjs');
  });
});

describe('Content-Security-Policy', () => {
  const csp = sec.buildCsp() as string;
  const dir = (name: string) => csp.split('; ').find((d) => d.startsWith(name + ' ')) ?? '';
  it('denies everything by default and forbids inline/eval script', () => {
    expect(dir('default-src')).toBe("default-src 'none'");
    expect(dir('script-src')).toBe("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
    expect(dir('object-src')).toBe("object-src 'none'");
    expect(dir('base-uri')).toBe("base-uri 'none'");
    expect(dir('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(dir('form-action')).toBe("form-action 'none'");
  });
  it('limits network calls to itself plus the three known hosts', () => {
    expect(dir('connect-src')).toBe("connect-src 'self' https://generativelanguage.googleapis.com https://archive.org https://en.wikipedia.org");
    expect(csp).not.toMatch(/connect-src[^;]*\*/);
  });
});

describe('loopback server sends the security headers', () => {
  let tmp = '';
  let srv: { port: number; close: () => Promise<void> };
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'));
    fs.mkdirSync(path.join(tmp, 'web'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'web', 'index.html'), '<!doctype html><title>app</title>');
    srv = await startLocalServer({
      webRoot: path.join(tmp, 'web'),
      apiModulePath: path.resolve('server/api.mjs'),
      apiOptions: { root: tmp, projectsDir: path.join(tmp, 'Projects'), dataDir: path.join(tmp, '.studio') },
    });
  });
  afterAll(async () => { await srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
  it.each(['/', '/missing.js'])('sets CSP, nosniff and no-referrer on %s', async (p) => {
    const r = await fetch(`http://127.0.0.1:${srv.port}${p}`);
    expect(r.headers.get('content-security-policy')).toBe(sec.buildCsp());
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
  });
  it('still serves the app', async () => {
    const r = await fetch(`http://127.0.0.1:${srv.port}/`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<title>app</title>');
  });
});

describe('permission handlers (deny by default)', () => {
  const origins = ['http://127.0.0.1:5555'];
  const mk = (granted = true) => {
    let req: any, chk: any;
    const consent = createConsentStore();
    if (granted) consent.grant({ partId: 'cam1', deviceId: 'dev-A', kind: 'video' });
    sec.hardenSession({ setPermissionRequestHandler: (f: any) => (req = f), setPermissionCheckHandler: (f: any) => (chk = f) }, () => origins, consent);
    return { req, chk, consent };
  };
  const ask = (h: any, perm: string, url: string, extra: Record<string, unknown> = {}) => { const cb = vi.fn(); h.req({}, perm, cb, { requestingUrl: url, ...extra }); return cb.mock.calls[0][0]; };
  const VIDEO = { mediaTypes: ['video'] };
  it('allows camera (video only) and clipboard write only for the app origin', () => {
    const h = mk();
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO)).toBe(true);
    expect(ask(h, 'clipboard-sanitized-write', 'http://127.0.0.1:5555/x')).toBe(true);
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'video' })).toBe(true);
  });
  it('denies the same permissions for any other origin', () => {
    const h = mk();
    expect(ask(h, 'media', 'https://evil.example/', VIDEO)).toBe(false);
    expect(ask(h, 'media', 'http://127.0.0.1:6666/', VIDEO)).toBe(false);
    expect(h.chk({}, 'media', 'https://evil.example', { mediaType: 'video' })).toBe(false);
  });
  it('without a user consent entry the camera is denied (request and check), even for the app origin', () => {
    const h = mk(false);
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO)).toBe(false);
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'video' })).toBe(false);
  });
  it('without a consent store at all, media is denied (deny by default)', () => {
    let req: any;
    sec.hardenSession({ setPermissionRequestHandler: (f: any) => (req = f), setPermissionCheckHandler: () => {} }, () => origins);
    const cb = vi.fn();
    req({}, 'media', cb, { requestingUrl: 'http://127.0.0.1:5555/', mediaTypes: ['video'] });
    expect(cb).toHaveBeenCalledWith(false);
  });
  it('one consent entry authorizes exactly one getUserMedia request, then the next is denied (re-open means re-ask)', () => {
    const h = mk();
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO)).toBe(true);
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO)).toBe(false);
  });
  it('a denied request (wrong origin or the other kind) does not burn the consent entry', () => {
    const h = mk();
    expect(ask(h, 'media', 'https://evil.example/', VIDEO)).toBe(false);
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', { mediaTypes: ['audio'] })).toBe(false);
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO)).toBe(true);
  });
  it('revoking consent makes the permission check deny again', () => {
    const h = mk();
    ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO);
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'video' })).toBe(true);
    h.consent.revoke('cam1', 'video');
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'video' })).toBe(false);
  });
  it.each([
    ['video + audio', { mediaTypes: ['video', 'audio'] }],
    ['audio + video', { mediaTypes: ['audio', 'video'] }],
    ['empty list', { mediaTypes: [] }],
    ['no mediaTypes', {}],
    ['not an array', { mediaTypes: 'video' }],
  ])('media request is denied when mediaTypes is %s (exactly one kind, never a mix)', (_n, extra) => {
    expect(ask(mk(), 'media', 'http://127.0.0.1:5555/', extra as Record<string, unknown>)).toBe(false);
  });
  it('microphone: audio-only request needs an audio consent entry, which is single use; a video entry never satisfies it', () => {
    const h = mk(false);
    const A = { mediaTypes: ['audio'] };
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', A)).toBe(false);
    h.consent.grant({ partId: 'cam1', deviceId: 'dev-A', kind: 'video' });
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', A)).toBe(false);
    h.consent.grant({ partId: 'mic1', deviceId: 'dev-M', kind: 'audio' });
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', A)).toBe(true);
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', A)).toBe(false);
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', VIDEO)).toBe(true); // the video entry was untouched
  });
  it('microphone: video+audio in one request stays denied even with both consents', () => {
    const h = mk();
    h.consent.grant({ partId: 'mic1', deviceId: 'dev-M', kind: 'audio' });
    expect(ask(h, 'media', 'http://127.0.0.1:5555/', { mediaTypes: ['video', 'audio'] })).toBe(false);
  });
  it('microphone: the check handler passes mediaType audio only while an audio consent is pending or live, for the app origin', () => {
    const h = mk(false);
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'audio' })).toBe(false);
    h.consent.grant({ partId: 'mic1', deviceId: 'dev-M', kind: 'audio' });
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'audio' })).toBe(true);
    expect(h.chk({}, 'media', 'https://evil.example', { mediaType: 'audio' })).toBe(false);
    h.consent.revoke('mic1', 'audio');
    expect(h.chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: 'audio' })).toBe(false);
  });
  it.each([['unknown'], [undefined]])('media check is denied when mediaType is %s', (mt) => {
    expect(mk().chk({}, 'media', 'http://127.0.0.1:5555', { mediaType: mt })).toBe(false);
  });
  it('media check without details is denied', () => {
    expect(mk().chk({}, 'media', 'http://127.0.0.1:5555')).toBe(false);
  });
  it.each(['geolocation', 'notifications', 'midi', 'serial', 'usb', 'hid', 'openExternal', 'clipboard-read', 'fullscreen', 'pointerLock'])('denies %s even for the app', (perm) => {
    const h = mk();
    expect(ask(h, perm, 'http://127.0.0.1:5555/')).toBe(false);
    expect(h.chk({}, perm, 'http://127.0.0.1:5555')).toBe(false);
  });
});

describe('navigation and window hardening', () => {
  const setup = () => {
    const handlers: Record<string, Function> = {};
    let openHandler: any;
    const contents = { on: (e: string, f: Function) => (handlers[e] = f), setWindowOpenHandler: (f: any) => (openHandler = f) };
    const openExternal = vi.fn();
    sec.hardenWebContents(contents, { isAppUrl: (u: string) => u.startsWith('http://127.0.0.1:5555/'), openExternal });
    return { handlers, openExternal, open: (url: string) => openHandler({ url }) };
  };
  const nav = (h: any, ev: string, url: string) => { const e = { preventDefault: vi.fn() }; h.handlers[ev](e, url); return e.preventDefault.mock.calls.length > 0; };
  it('lets the app navigate inside itself', () => {
    const h = setup();
    expect(nav(h, 'will-navigate', 'http://127.0.0.1:5555/#/docs')).toBe(false);
    expect(h.openExternal).not.toHaveBeenCalled();
  });
  it('blocks leaving the app; https goes to the system browser, other schemes are dropped', () => {
    const h = setup();
    expect(nav(h, 'will-navigate', 'https://example.com/x')).toBe(true);
    expect(h.openExternal).toHaveBeenCalledWith('https://example.com/x');
    for (const bad of ['http://example.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'not a url']) {
      h.openExternal.mockClear();
      expect(nav(h, 'will-navigate', bad)).toBe(true);
      expect(h.openExternal).not.toHaveBeenCalled();
    }
  });
  it('blocks redirects out of the app and webviews', () => {
    const h = setup();
    expect(nav(h, 'will-redirect', 'https://evil.example/')).toBe(true);
    expect(nav(h, 'will-redirect', 'http://127.0.0.1:5555/ok')).toBe(false);
    const e = { preventDefault: vi.fn() };
    h.handlers['will-attach-webview'](e);
    expect(e.preventDefault).toHaveBeenCalled();
  });
  it('never opens a new window', () => {
    const h = setup();
    expect(h.open('https://example.com/')).toEqual({ action: 'deny' });
    expect(h.openExternal).toHaveBeenCalledWith('https://example.com/');
    h.openExternal.mockClear();
    expect(h.open('file:///etc/passwd')).toEqual({ action: 'deny' });
    expect(h.openExternal).not.toHaveBeenCalled();
  });
});

describe('mobile (Capacitor) config', () => {
  it('does not allow mixed content on Android', () => {
    const cfg = JSON.parse(read('mobile/capacitor.config.json'));
    expect(cfg.android.allowMixedContent).toBe(false);
  });
});

describe('review nits', () => {
  it('Permissions-Policy has no unrecognised bluetooth token', () => {
    expect(sec.securityHeaders()['Permissions-Policy']).not.toMatch(/bluetooth/);
    expect(sec.securityHeaders()['Permissions-Policy']).toMatch(/camera=\(self\)/);
  });
  it('adds the CSP to file:// responses (fallback when the loopback server cannot start) and leaves other URLs alone', () => {
    let listener: any;
    sec.hardenSession(
      { setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, webRequest: { onHeadersReceived: (f: any) => (listener = f) } },
      () => ['file://']
    );
    expect(typeof listener).toBe('function');
    const run = (url: string) => { const cb = vi.fn(); listener({ url, responseHeaders: { A: ['1'] } }, cb); return cb.mock.calls[0][0].responseHeaders; };
    const f = run('file:///app/index.html');
    expect(f['Content-Security-Policy'][0]).toContain("default-src 'none'");
    expect(f.A).toEqual(['1']);
    expect(run('https://archive.org/x')['Content-Security-Policy']).toBeUndefined();
  });
});
