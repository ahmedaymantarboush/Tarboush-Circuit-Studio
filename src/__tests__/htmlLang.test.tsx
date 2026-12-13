import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); document.documentElement.removeAttribute('lang'); document.documentElement.removeAttribute('dir'); });
const mount = async () => { const h = document.createElement('div'); document.body.appendChild(h); await act(async () => { createRoot(h).render(<App />); }); };
describe('document language follows the chosen language', () => {
  it('AR (Egyptian) sets lang="ar-EG"', async () => {
    localStorage.setItem('tcs-guided-tour-seen-v1', '1'); localStorage.setItem('tarboush_ui_lang_v1', 'AR');
    await mount();
    expect(document.documentElement.lang).toBe('ar-EG');
  });
  it('EN sets lang="en"', async () => {
    localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    await mount();
    expect(document.documentElement.lang).toBe('en');
  });
  it('the autosave-restored toast date uses the Arabic locale in AR', async () => {
    localStorage.setItem('tarboush_ui_lang_v1', 'AR'); localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    const { formatWhen } = await import('../services/toastStrings');
    const ts = new Date(2026, 10, 27, 0, 31).getTime();
    expect(formatWhen('AR', ts)).toMatch(/[\u0660-\u0669]/);
    expect(formatWhen('EN', ts)).not.toMatch(/[\u0660-\u0669]/);
  });
});
// The direction is the document's, so a modal nobody patched inherits it. Before this only NoisePanel and GuidedTour set
// dir on their own body, so every other modal inherited LTR inside an Arabic UI (main, 13 Dec).
describe('the document direction follows the language', () => {
  it('AR sets dir="rtl" on the document element', async () => {
    localStorage.setItem('tcs-guided-tour-seen-v1', '1'); localStorage.setItem('tarboush_ui_lang_v1', 'AR');
    await mount();
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
  });
  it('EN sets dir="ltr"', async () => {
    localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    await mount();
    expect(document.documentElement.getAttribute('dir')).toBe('ltr');
  });
});
