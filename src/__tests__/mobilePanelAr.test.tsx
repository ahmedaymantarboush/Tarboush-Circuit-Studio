import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { makeEB, EBAR } from '../services/editorBarStrings';
import { EBMSA } from '../services/editorBarStringsMsa';
import { isolateLatin } from '../services/boardOptionsStrings';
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
      const MORE = ['mobToolsTitle', 'mobTour', 'mobAddPartBoard', 'mobWifiMqtt', 'mobRadio', 'mobNoise', 'mobShare', 'mobRecord', 'mobSaveSnap', 'mobExportTcs', 'mobExportBom', 'mobInstallApp'] as const;
      for (const k of MORE) expect((document.body.textContent ?? '').includes(T(k)), k).toBe(true);
      for (const k of ['loadFirmware', 'buildPart', 'buildChip', 'checkCircuit', 'sendToBoard'] as const) expect(b.some((x) => x.includes(T(k))), k).toBe(true);
      const all = document.body.textContent ?? '';
      for (const w of ['Take the tour', 'Add Part / Board', 'Load firmware', 'Build a chip', 'Build a part', 'Check circuit', 'Send to real board', 'Wi-Fi & MQTT', 'simulated', 'Realistic noise', 'Save Snapshot', 'Record & Snapshot', 'Export BOM', 'Export .TCS', 'Share / Embed', 'Install Mobile', 'Quick Exports']) expect(all, w).not.toContain(w);
      for (const w of ['New Project Wizard', 'AI Circuit Studio', 'Datasheets (Offline/Live)']) expect(all).not.toContain(w);
    });
    it('Tools-tab buttons can wrap (the clipped-text fix is in the stylesheet)', async () => {
      const css = (await import('node:fs')).readFileSync('src/index.css', 'utf8');
      expect(css).toMatch(/\.mobile-nav-grid > \.btn \{[^}]*white-space: normal/);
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
      expect(all).toContain(T('mobNoCompHint')); expect(all).not.toContain('Tap any resistor');
      // bidi: .HEX and the baud run are each their own left-to-right isolate
      expect(T('mobFlashHex')).toMatch(/\u2066\.HEX\u2069/);
      expect(T('mobMode', 'ESPIDF', 115200)).toMatch(/\u2066\u2068115200\u2069 baud\u2069/);
      expect(all).toContain('\u2066\u2068115200\u2069 baud\u2069');
      if (lang === 'MSA') expect(T('mobFlashHex').replace(/[\u2066-\u2069]/g, '')).toBe('رفع ملف .HEX');
      if (lang === 'AR') expect(T('mobFlashHex').replace(/[\u2066-\u2069]/g, '')).toBe('ارفع ملف .HEX');
    });
    if (lang === 'MSA') it('MSA words of this panel pass the Egyptian-only list', () => {
      for (const k of ['mobTabCircuit', 'mobTabCode', 'mobTabConsole', 'mobTabInspector', 'mobTabTools', 'mobNoComp', 'mobNoCompHint', 'mobFetchDatasheet', 'mobDatasheets', 'mobAiStudio', 'barDatasheet', 'mobToolsTitle', 'mobTour', 'mobAddPartBoard', 'mobWifiMqtt', 'mobRadio', 'mobNoise', 'mobShare', 'mobRecord', 'mobSaveSnap', 'mobExportTcs', 'mobExportBom', 'mobInstallApp', 'mobBackCanvas'] as const) expect(T(k), k).not.toMatch(EGYPTIAN_ONLY);
    });
  });
}

describe('English file types in the mobile strings are LTR isolates (the dot must not jump)', () => {
  const CASES: [string, string][] = [['mobFlashHex', '.HEX'], ['mobExportTcs', '.TCS'], ['mobExportBom', '.CSV']];
  for (const [name, table] of [['AR', EBAR], ['MSA', EBMSA]] as const) for (const [k, ext] of CASES) {
    it(`${name} ${k}: the raw string and the rendered text wrap ${ext} in one isolate`, () => {
      const raw = (table as Record<string, string>)[k];
      expect(raw).toContain(`\u2066${ext}\u2069`);
      const out = makeEB(name)(k as 'mobFlashHex');
      expect(out).toContain(`\u2066${ext}\u2069`);
      expect(out.split(`\u2066${ext}\u2069`).length).toBe(2);
      expect(out.replace(/\u2066[^\u2069]*\u2069/g, '')).not.toMatch(/[A-Za-z]/);
      expect(out).not.toMatch(/\u2066[^\u2069]*\u2066/);
    });
  }
  it('isolateLatin does not wrap twice and still wraps bare words and dotted extensions', () => {
    expect(isolateLatin('\u2066.HEX\u2069')).toBe('\u2066.HEX\u2069');
    expect(isolateLatin('ملف .HEX و Wi-Fi')).toBe('ملف \u2066.HEX\u2069 و \u2066Wi-Fi\u2069');
  });
  it('the rendered Tools tab has the isolated extensions in the buttons', async () => {
    await mount('MSA'); await tab(4);
    const t = texts().join(' ');
    expect(t).toContain('\u2066.TCS\u2069'); expect(t).toContain('\u2066.CSV\u2069');
  });
});

describe('MSA Tools tab keeps its exact Modern Standard wording and differs from Egyptian', () => {
  const MSA_TOOLS: Record<string, string> = {
    mobToolsTitle: 'أدوات الاستوديو والتصدير السريع', mobTour: 'ابدأ الجولة التعريفية', mobAddPartBoard: 'إضافة قطعة أو لوحة',
    mobNoise: 'ضوضاء واقعية', mobShare: 'مشاركة أو تضمين', mobRecord: 'تسجيل والتقاط لقطة', mobSaveSnap: 'حفظ لقطة',
    mobExportTcs: 'تصدير ملف \u2066.TCS\u2069', mobExportBom: 'تصدير \u2066BOM\u2069 بصيغة \u2066.CSV\u2069', mobInstallApp: 'تثبيت التطبيق (جوال أو حاسوب)',
  };
  const iso = (x: string) => x.replace(/\u2066[^\u2069]*\u2069/g, '').replace(/[\u2068\u2069]/g, '');
  it('the rendered MSA Tools tab shows the exact MSA strings, each Arabic, with no English outside isolates and no Egyptian-only words', async () => {
    await mount('MSA'); await tab(4);
    const body = document.body.textContent ?? '';
    for (const [k, v] of Object.entries(MSA_TOOLS)) {
      expect(body, k).toContain(v);
      expect(v, k).toMatch(/[\u0600-\u06FF]/);
      expect(iso(v), k).not.toMatch(/[A-Za-z]/);
      expect(v, k).not.toMatch(EGYPTIAN_ONLY);
      expect(makeEB('MSA')(k as 'mobTour'), k).toBe(v);
    }
  });
  it('the Egyptian set words are different from MSA for the same keys, and not Egyptian in MSA', () => {
    for (const k of ['mobTour', 'mobAddPartBoard', 'mobShare', 'mobSaveSnap', 'mobExportTcs', 'mobExportBom', 'mobInstallApp'] as const) {
      expect(EBMSA[k], k).not.toBe(EBAR[k]);
    }
  });
  it('the rendered Egyptian Tools tab shows the Egyptian strings, not the MSA ones', async () => {
    await mount('AR'); await tab(4);
    const body = document.body.textContent ?? '';
    for (const k of ['mobTour', 'mobExportTcs', 'mobExportBom'] as const) { expect(body).toContain(makeEB('AR')(k)); expect(body).not.toContain(makeEB('MSA')(k)); }
  });
});
