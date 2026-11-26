import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubPanel } from '../components/GitHubPanel';
import { EN, AR, makeT } from '../services/githubStrings';
import { friendlyError } from '../services/githubBridge';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
function mount(lang: string) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host); act(() => root.render(<GitHubPanel onClose={() => {}} lang={lang} />)); return host;
}
afterEach(() => { document.body.innerHTML = ''; delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop; });

describe('session-only warning is translated by code', () => {
  const setup = (warningCode?: string) => (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = {
    github: { status: vi.fn(() => ok({ connected: true, storage: 'session-only', warning: 'English fallback text', ...(warningCode ? { warningCode } : {}) })), saveToken: vi.fn(), clearToken: vi.fn() },
    folder: { pick: vi.fn() }, vcs: {},
  };
  it('AR shows the Arabic text for code session-only', async () => {
    setup('session-only'); const h = mount('AR'); await flush();
    const a = h.querySelector('[role="alert"]')!.textContent!;
    expect(a).toBe(AR.sessionOnly); expect(a).toMatch(/[\u0600-\u06FF]/);
  });
  it('EN with the code shows the English warning text from the app', async () => {
    setup('session-only'); const h = mount('EN'); await flush();
    expect(h.querySelector('[role="alert"]')!.textContent).toBe('English fallback text');
  });
  it('an unknown or missing code falls back to the English text in AR', async () => {
    setup('something-new'); let h = mount('AR'); await flush();
    expect(h.querySelector('[role="alert"]')!.textContent).toBe('English fallback text');
    document.body.innerHTML = ''; setup(); h = mount('AR'); await flush();
    expect(h.querySelector('[role="alert"]')!.textContent).toBe('English fallback text');
  });
});

describe('GitHub panel Arabic strings', () => {
  it('Arabic has every English key, nothing empty, and placeholders match', () => {
    for (const k of Object.keys(EN) as (keyof typeof EN)[]) {
      expect(AR[k], k).toBeTruthy();
      expect((AR[k].match(/\{\d\}/g) ?? []).sort(), k).toEqual((EN[k].match(/\{\d\}/g) ?? []).sort());
    }
    expect(Object.keys(AR).sort()).toEqual(Object.keys(EN).sort());
  });
  it('every Arabic sentence has Arabic letters (only URLs and ids may stay Latin)', () => {
    const latinOk = new Set(['repoPlaceholder', 'newBranchPlaceholder']);
    for (const [k, v] of Object.entries(AR)) if (!latinOk.has(k)) expect(v, k).toMatch(/[\u0600-\u06FF]/);
  });
  it('other languages fall back to English; AR switches', () => {
    expect(makeT('FR')('connect')).toBe('Connect'); expect(makeT(undefined)('connect')).toBe('Connect');
    expect(makeT('AR')('copied', 'main')).toContain('main');
  });
  it('web build message is Arabic in AR', () => {
    expect(mount('AR').textContent).toMatch(/تطبيق سطح المكتب/);
  });
  it('desktop panel is Arabic in AR and keeps the token, link and email boxes left-to-right', async () => {
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = {
      github: { status: vi.fn(() => ok({ connected: false, storage: 'os-keychain' })), saveToken: vi.fn(), clearToken: vi.fn() },
      folder: { pick: vi.fn(() => ok({ rootId: 'r1', name: 'my-circuit' })) },
      vcs: { status: vi.fn(() => ok({ branch: 'main', files: [{ path: 'a.ino', state: 'modified' }] })), branches: vi.fn(() => ok({ current: 'main', branches: ['main'] })), diff: vi.fn(), clone: vi.fn(), commit: vi.fn(), checkout: vi.fn(), pull: vi.fn(), push: vi.fn() },
    };
    const h = mount('AR'); await flush();
    expect(h.textContent).toMatch(/اربط جيت هاب/); expect(h.textContent).not.toMatch(/Connect GitHub/);
    expect((h.querySelector('[aria-label="رمز جيت هاب"]') as HTMLInputElement).dir).toBe('ltr');
    await act(async () => { [...h.querySelectorAll('button')].find((b) => /اختار مجلد/.test(b.textContent ?? ''))!.click(); }); await flush();
    expect(h.textContent).toMatch(/اتعدّل/); expect(h.textContent).toContain('a.ino');
    expect((h.querySelector('[aria-label="رابط المستودع"]') as HTMLInputElement).dir).toBe('ltr');
    expect(h.textContent).not.toMatch(/Save changes|Your changes/);
  });
  it('error mapper speaks Arabic in AR and English by default', () => {
    expect(friendlyError({ message: 'HTTP 401' }, 'AR')).toBe(AR.e401);
    expect(friendlyError({ message: 'HTTP 401' })).toBe(EN.e401);
  });
});
