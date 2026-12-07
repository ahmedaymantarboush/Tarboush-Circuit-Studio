import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { isAr, htmlLangOf, parseUiLang } from '../services/uiLang';
import { languageMenuItems, chooseLanguage } from './helpers/langControl';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); document.documentElement.removeAttribute('lang'); });
const mount = async () => { const h = document.createElement('div'); document.body.appendChild(h); await act(async () => { createRoot(h).render(<App />); }); };
const seed = (l?: string) => { localStorage.setItem('tcs-guided-tour-seen-v1', '1'); if (l) localStorage.setItem('tarboush_ui_lang_v1', l); };

describe('three UI languages: Egyptian (AR), Modern Standard (MSA), English (EN)', () => {
  it('both Arabic variants are Arabic and right to left; the rest are not', () => {
    expect(isAr('AR')).toBe(true);
    expect(isAr('MSA')).toBe(true);
    for (const l of ['EN', 'ES', 'FR', 'DE', undefined, 'xx']) expect(isAr(l)).toBe(false);
  });
  it('html lang: ar-EG for Egyptian, ar for MSA', () => {
    expect(htmlLangOf('AR')).toBe('ar-EG');
    expect(htmlLangOf('MSA')).toBe('ar');
    expect(htmlLangOf('EN')).toBe('en');
  });
  it('a saved choice is read back; anything unknown falls back to EN', () => {
    for (const l of ['EN', 'AR', 'MSA', 'ES', 'FR', 'DE']) expect(parseUiLang(l)).toBe(l);
    for (const l of ['', 'ar', 'junk', null, undefined]) expect(parseUiLang(l as never)).toBe('EN');
  });
  it('the app applies lang and rtl for a saved MSA choice and for Egyptian', async () => {
    seed('MSA'); await mount();
    expect(document.documentElement.lang).toBe('ar');
    expect(document.querySelector('.platform-shell')?.getAttribute('dir')).toBe('rtl');
  });
  it('Egyptian saved choice gives ar-EG and rtl', async () => {
    seed('AR'); await mount();
    expect(document.documentElement.lang).toBe('ar-EG');
    expect(document.querySelector('.platform-shell')?.getAttribute('dir')).toBe('rtl');
  });
  it('English stays ltr', async () => {
    seed(); await mount();
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('.platform-shell')?.getAttribute('dir')).toBe('ltr');
  });
  it('the control offers all three and choosing MSA saves it', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1500, configurable: true });
    seed(); await mount();
    // What a person sees when they open the caret: every language by its own name, with the two Arabic variants apart.
    const offered = await languageMenuItems();
    expect(offered.some((t) => t.includes('English'))).toBe(true);
    expect(offered.some((t) => t.includes('مصري'))).toBe(true);
    expect(offered.some((t) => t.includes('فصحى'))).toBe(true);
    await chooseLanguage('فصحى');
    expect(localStorage.getItem('tarboush_ui_lang_v1')).toBe('MSA');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.querySelector('.platform-shell')?.getAttribute('dir')).toBe('rtl');
  });
});

describe('guard (a source scan, not behaviour): no component or table tests for Arabic with a bare comparison with the AR code (any variable, spacing or quote style)', () => {
  it('everything asks isAr(lang), so MSA is never treated as English', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = `${d}/${n}`; return statSync(p).isDirectory() ? (n === '__tests__' ? [] : walk(p)) : /\.tsx?$/.test(n) ? [p] : []; });
    const bad = walk('src').filter((f) => !f.endsWith('services/uiLang.ts')).filter((f) => /[!=]==?\s*['"`]AR['"`]|['"`]AR['"`]\s*[!=]==?|case\s+['"`]AR['"`]/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
