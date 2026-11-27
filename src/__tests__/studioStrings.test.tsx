// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { SEN, SAR, SMSA, makeST } from '../services/studioStrings';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

vi.mock('../services/datasheetService', async (orig) => ({
  ...(await orig<typeof import('../services/datasheetService')>()),
  searchDatasheetOnline: vi.fn(async (q: string) => ({ query: q, summary: 'Tiny test chip.', specs: { Supply: '3.3V' }, errorNote: 'Note: "quoted".', hits: [{ source: 'Test', title: 'Doc "A".', subtitle: 'Sub (rev. B).', url: 'https://example.com/a.pdf', embedUrl: 'https://example.com/e' }], fetchedOnline: true })),
}));
import { DatasheetModal } from '../components/DatasheetModal';
import { ComponentStudioModal } from '../components/ComponentStudioModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ARABIC = /[\u0600-\u06FF]/;
const ph = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();

describe('studio strings', () => {
  it('all three sets have the same keys, none empty, same placeholders as English', () => {
    const keys = Object.keys(SEN);
    expect(Object.keys(SAR).sort()).toEqual([...keys].sort());
    expect(Object.keys(SMSA).sort()).toEqual([...keys].sort());
    for (const k of keys as (keyof typeof SEN)[]) {
      for (const set of [SAR, SMSA]) {
        expect(set[k].trim().length, k).toBeGreaterThan(0);
        expect(ph(set[k]), k).toBe(ph(SEN[k]));
        expect(set[k], k).toMatch(ARABIC);
      }
    }
  });
  it('MSA has no Egyptian-only words, and differs from Egyptian for most keys', () => {
    const keys = Object.keys(SEN) as (keyof typeof SEN)[];
    for (const k of keys) expect(SMSA[k], k).not.toMatch(EGYPTIAN_ONLY);
    const diff = keys.filter((k) => SMSA[k] !== SAR[k]).length;
    expect(diff / keys.length).toBeGreaterThan(0.6);
  });
  it('MSA says صمام ثنائي for diode', () => { expect(SMSA.bDiode).toContain('صمام ثنائي'); });
  it('the Egyptian-only list catches the words QA named', () => {
    for (const w of ['هات', 'اتملا', 'بنجيب', 'بندوّر', 'املا']) expect(`x ${w} y`).toMatch(EGYPTIAN_ONLY);
  });
  it('makeST picks the right table and fills values', () => {
    expect(makeST('EN')('pins', 3)).toBe('Pins (3)');
    expect(makeST('AR')('pins', 3)).toBe(SAR.pins.replace('{0}', '3'));
    expect(makeST('MSA')('pins', 3)).toBe(SMSA.pins.replace('{0}', '3'));
    expect(makeST(undefined)('close')).toBe('Close');
  });
});

const mount = async (el: React.ReactElement) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { createRoot(host).render(el); });
  await act(async () => { await Promise.resolve(); });
  return host;
};
describe('windows follow the UI language', () => {
  for (const lang of ['EN', 'AR', 'MSA'] as const) {
    const T = lang === 'MSA' ? SMSA : lang === 'AR' ? SAR : SEN;
    it(`Component Studio in ${lang}`, async () => {
      const h = await mount(<ComponentStudioModal initialDraft={null} isEditingBuiltin={false} lang={lang} onSave={() => {}} onClose={() => {}} />);
      const txt = h.textContent ?? '';
      expect(txt).toContain(T.stNew); expect(txt).toContain(T.save); expect(txt).toContain(T.name); expect(txt).toContain(T.addPin);
      expect(txt).toContain(T.bResistor); expect(txt).toContain(T.nPin.replace('{0}', '8'));
      expect(h.querySelector('.modal-card')?.getAttribute('dir')).toBe(lang === 'EN' ? null : 'rtl');
      if (lang !== 'EN') { expect(txt).not.toContain('Component Name'); expect(txt).not.toContain('Save Component'); }
      expect((h.querySelector('input[placeholder="https://..."]') as HTMLInputElement).dir).toBe('ltr');
      expect((h.querySelector('textarea') as HTMLTextAreaElement).dir).toBe('auto');
      const pinId = h.querySelector(`input[placeholder="${T.pinId}"]`) as HTMLInputElement;
      expect(pinId, 'pin id placeholder is translated').toBeTruthy(); expect(pinId.dir).toBe('ltr');
      expect((h.querySelector(`input[placeholder="${T.pinLabel}"]`) as HTMLInputElement).dir).toBe('ltr');
      const cats = [...h.querySelectorAll('select')][0].textContent ?? '';
      expect(cats).toContain(T.catPassives); expect(cats).toContain(T.catCustom);
      if (lang !== 'EN') expect(cats).not.toContain('Sensors');
    });
    it(`Datasheet window in ${lang}`, async () => {
      const h = await mount(<DatasheetModal initialQuery="TST1" lang={lang} onClose={() => {}} onCreateComponentFromDatasheet={() => {}} />);
      const txt = h.textContent ?? '';
      expect(txt).toContain(T.dsTitle); expect(txt).toContain(T.dsImport); expect(txt).toContain(T.dsLive);
      expect(txt).toContain(T.dsDocs.replace('{0}', '1')); expect(txt).toContain(T.dsOpen); expect(txt).toContain(T.dsPreview);
      expect((h.querySelector('input.input') as HTMLInputElement).placeholder).toBe(T.dsSearchPh);
      expect(h.querySelector('p')?.getAttribute('dir')).toBe('ltr');
      // every English datasheet text (source chip, title, subtitle, note, spec chip) is LTR English inside the RTL card
      for (const needle of ['Test', 'Doc "A".', 'Sub (rev. B).', 'Note: "quoted".', 'Supply: ']) {
        const el = [...h.querySelectorAll('span,div')].find((e) => e.children.length === 0 && (e.textContent ?? '').startsWith(needle));
        expect(el, needle).toBeTruthy();
        expect(el!.closest('[dir="ltr"]'), needle).toBeTruthy();
        expect(el!.closest('[lang="en"]'), needle).toBeTruthy();
      }
      if (lang !== 'EN') expect(txt).not.toContain('Fetch from Internet');
    });
  }
});
