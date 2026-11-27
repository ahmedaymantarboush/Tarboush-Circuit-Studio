import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { makeEB } from '../services/editorBarStrings';
import { EGYPTIAN_ONLY } from './helpers/egyptian';
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
const mount = async (lang: string) => {
  Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });
  localStorage.setItem('tcs-guided-tour-seen-v1', '1'); localStorage.setItem('tarboush_ui_lang_v1', lang);
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { createRoot(host).render(<App />); });
};
const tab = async (i: number) => { await act(async () => { (document.querySelectorAll('.mobile-tab-btn')[i] as HTMLElement).click(); }); };
const texts = () => [...document.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim());

for (const lang of ['MSA', 'AR'] as const) {
  describe(`400px editor in ${lang}`, () => {
    const T = makeEB(lang);
    it('selected-board bar: Datasheet label and Remove Board title come from the table', async () => {
      await mount(lang);
      const bar = [...document.querySelectorAll('button')];
      expect(bar.some((b) => (b.textContent ?? '').includes(T('barDatasheet')))).toBe(true);
      expect(bar.some((b) => b.getAttribute('title') === T('tipRemoveBoard'))).toBe(true);
      const all = document.body.textContent + ' ' + bar.map((b) => b.getAttribute('title') ?? '').join(' ');
      expect(all).not.toContain('Remove Board'); expect(all).not.toMatch(/(^|\s)Datasheet(\s|$)/);
    });
    it('bottom tabs are translated', async () => {
      await mount(lang);
      const labels = [...document.querySelectorAll('.mobile-tab-btn')].map((b) => (b.textContent ?? '').trim());
      expect(labels).toEqual([T('mobTabCircuit'), T('mobTabCode'), T('mobTabConsole'), T('mobTabInspector'), T('mobTabTools')]);
    });
    it('Tools tab: board card and list are translated', async () => {
      await mount(lang); await tab(4);
      const b = texts();
      for (const k of ['mobNewProject', 'mobDatasheets', 'mobAiStudio'] as const) expect(b.some((x) => x.includes(T(k))), k).toBe(true);
      const all = document.body.textContent ?? '';
      for (const w of ['New Project Wizard', 'AI Circuit Studio', 'Datasheets (Offline/Live)']) expect(all).not.toContain(w);
    });
    it('Inspector tab with nothing selected is translated', async () => {
      await mount(lang); await tab(3);
      const all = document.body.textContent ?? '';
      expect(all).toContain(T('mobNoComp'));
      expect(all).not.toContain('No Component Selected');
      const b = texts();
      expect(b.some((x) => x.includes(T('mobBoardOptions')))).toBe(true);
      expect(b.some((x) => x.includes(T('mobFlashHex')))).toBe(true);
      expect(all).not.toContain('Board Options'); expect(all).not.toContain('Flash .HEX'); expect(all).not.toMatch(/Mode: /);
      expect(all).toContain(T('mobMode', 'ARDUINO', 115200).replace(/\u2068|\u2069/g, '').split(' ')[0]);
      if (lang === 'MSA') expect(T('mobFlashHex')).toBe('رفع ملف .HEX');
      if (lang === 'AR') expect(T('mobFlashHex')).toBe('ارفع ملف .HEX');
    });
    if (lang === 'MSA') it('MSA words of this panel pass the Egyptian-only list', () => {
      for (const k of ['mobTabCircuit', 'mobTabCode', 'mobTabConsole', 'mobTabInspector', 'mobTabTools', 'mobNoComp', 'mobNoCompHint', 'mobFetchDatasheet', 'mobDatasheets', 'mobAiStudio', 'barDatasheet'] as const) expect(T(k), k).not.toMatch(EGYPTIAN_ONLY);
    });
  });
}
