import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { TOUR_AR, TOUR_MSA } from '../services/tourStrings';
import { pageTitle } from '../services/pageTitles';
import { ONAR, ONMSA, ONEN, makeONT } from '../services/openNoticeStrings';
import { NAR, NMSA, NEN, makeNT } from '../services/noiseStrings';
import { ACCURACY_TEXT, ACCURACY_MSA, accuracyText } from '../catalog/accuracyLabel';
import { EMU_TEXT, EMU_MSA, ENGINE_TEXT, ENGINE_TEXT_MSA, ENGINE_TIP, ENGINE_TIP_MSA, EmulationBadge } from '../components/EmulationBadge';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const clean = (s: string) => s.replace(/[\u2066-\u2069]/g, ' ');
const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Array.isArray(o) ? o.flatMap(flat) : o && typeof o === 'object' ? Object.values(o).flatMap(flat) : []);
const shape = (o: unknown): unknown => (typeof o === 'string' ? 's' : Array.isArray(o) ? o.map(shape) : Object.fromEntries(Object.entries(o as object).map(([k, v]) => [k, shape(v)])));

describe('MSA for the small tables: same shape, nothing empty, no Egyptian-only words', () => {
  const pairs: [string, unknown, unknown][] = [
    ['tour', TOUR_AR, TOUR_MSA], ['openNotices', ONAR, ONMSA], ['noise', NAR, NMSA], ['accuracy', ACCURACY_TEXT.AR, ACCURACY_MSA],
    ['emulation', EMU_TEXT.AR, EMU_MSA], ['engine', ENGINE_TEXT.AR, ENGINE_TEXT_MSA], ['engineTip', ENGINE_TIP.AR, ENGINE_TIP_MSA],
  ];
  for (const [name, ar, msa] of pairs) {
    it(`${name}`, () => {
      expect(shape(msa)).toEqual(shape(ar));
      for (const s of flat(msa)) { expect(s.trim()).toBeTruthy(); expect(s).toMatch(/[\u0600-\u06FF]/); expect(EGYPTIAN_ONLY.test(clean(s)), s).toBe(false); }
      if (name !== 'engine') expect(flat(msa).join('|')).not.toBe(flat(ar).join('|'));
    });
  }
  it('noise and notice tables keep the same keys as English', () => {
    expect(Object.keys(NMSA).sort()).toEqual(Object.keys(NEN).sort());
    expect(Object.keys(ONMSA).sort()).toEqual(Object.keys(ONEN).sort());
  });
});

describe('the app reads the MSA tables when MSA is chosen', () => {
  it('page titles (and AR still reads the Egyptian title, not English)', () => { expect(pageTitle('docs', 'AR')).toMatch(/[\u0600-\u06FF]/); expect(pageTitle('docs', 'MSA')).not.toBe(pageTitle('docs', 'AR')); expect(pageTitle('docs', 'MSA')).toMatch(/[\u0600-\u06FF]/); expect(EGYPTIAN_ONLY.test(pageTitle('examples', 'MSA'))).toBe(false); });
  it('noise, notices, accuracy', () => {
    expect(makeNT('MSA')('title')).toBe(NMSA.title);
    expect(makeONT('MSA').t('close')).toBe(ONMSA.close);
    expect(makeONT('MSA').count(2)).toMatch(/[\u0600-\u06FF]/);
    expect(accuracyText('ideal', 'MSA')).toBe(ACCURACY_MSA.ideal);
    expect(accuracyText('ideal', 'AR')).toBe(ACCURACY_TEXT.AR.ideal);
  });
  it('emulation chip', () => {
    const h = document.createElement('div'); document.body.appendChild(h);
    act(() => { createRoot(h).render(<EmulationBadge lang="MSA" getLevel={() => 'interpreted'} getEngine={() => ({ kind: 'interpreter', name: 'x' })} />); });
    expect(h.querySelector('[data-emulation]')!.textContent).toBe(EMU_MSA.interpreted.label);
    expect(h.querySelector('[data-engine]')!.textContent).toBe(ENGINE_TEXT_MSA.interpreter);
    expect(h.querySelector('[data-engine]')!.getAttribute('title')!.startsWith(ENGINE_TIP_MSA.interpreter)).toBe(true);
  });
});
