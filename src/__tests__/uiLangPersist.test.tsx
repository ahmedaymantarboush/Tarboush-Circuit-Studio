// The chosen interface language survives a reload, and the first-run tour is shown in it.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { TOUR_AR } from '../services/tourStrings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const KEY = 'tarboush_ui_lang_v1';
beforeEach(() => { localStorage.clear(); Object.defineProperty(window, 'innerWidth', { value: 1500, configurable: true }); });
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
const mountApp = async () => {
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { createRoot(host).render(<App />); });
  return host;
};
describe('UI language persists', () => {
  it('choosing Arabic is stored', async () => {
    await mountApp();
    const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'AR')) as HTMLSelectElement;
    await act(async () => { sel.value = 'AR'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(localStorage.getItem(KEY)).toBe('AR');
  });
  it('a stored Arabic choice is used on the next load', async () => {
    localStorage.setItem(KEY, 'AR'); localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    await mountApp();
    expect(document.querySelector('.platform-shell')?.getAttribute('dir')).toBe('rtl');
  });
  it('a first-time visitor with a stored Arabic choice sees the tour in Arabic', async () => {
    localStorage.setItem(KEY, 'AR');
    await mountApp();
    const d = document.querySelector('[role=dialog]');
    expect(d?.textContent).toContain(TOUR_AR.skip);
    expect(d?.textContent).not.toContain('Skip tour');
  });
  it('junk or no stored value falls back to English', async () => {
    localStorage.setItem(KEY, 'zz'); localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    await mountApp();
    expect(document.querySelector('.platform-shell')?.getAttribute('dir')).toBe('ltr');
  });
});
