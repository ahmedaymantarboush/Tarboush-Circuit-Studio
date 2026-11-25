// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const require_ = createRequire(import.meta.url);

describe('desktop smoke helpers', async () => {
  const lib = await import('../../scripts/desktop-smoke-lib.mjs');
  const good = [
    { type: 'page', title: 'Tarboush Circuit Studio — x', url: 'http://127.0.0.1:39499/' },
    { type: 'service_worker', url: 'http://127.0.0.1:39499/sw.js' },
  ];
  it('accepts a loopback page plus service worker', () => expect(lib.checkTargets(good)).toEqual([]));
  it('rejects a missing page, a non-loopback page and a missing service worker', () => {
    expect(lib.checkTargets([]).join()).toMatch(/no page/);
    expect(lib.checkTargets([{ type: 'page', title: 'x', url: 'https://evil.example/' }, good[1]]).join()).toMatch(/loopback/);
    expect(lib.checkTargets([good[0]]).join()).toMatch(/service worker/);
  });
  it('checks the security headers against desktop/security.cjs', () => {
    const sec = require_('../../desktop/security.cjs');
    expect(lib.checkHeaders(sec.securityHeaders())).toEqual([]);
    expect(lib.checkHeaders({}).join()).toMatch(/Content-Security-Policy/);
    expect(lib.checkHeaders({ 'content-security-policy': "default-src *", 'x-content-type-options': 'nosniff' }).join()).toMatch(/default-src 'none'/);
  });
});
