// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { XEN, XAR, XMSA, makeXT } from '../services/examplesStrings';
import { DEMO_DESC_AR, DEMO_DESC_MSA } from '../services/demoDescriptions';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { ExamplesPage } from '../pages/ExamplesPage';
import { BoardSimulatorsPage } from '../pages/BoardSimulatorsPage';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ARABIC = /[\u0600-\u06FF]/;
const ph = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
const mount = (el: React.ReactElement) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(el));
  return host;
};
// Latin tokens that carry a digit (part numbers, values, pin names): they must survive translation unchanged.
const techTokens = (s: string) => (s.match(/[A-Za-z]*\d[\w./\-]*/g) ?? []).map((x) => x.replace(/[.,]+$/, '')).filter((x) => !/^[\d.]+-[A-Za-z]+$/.test(x));

describe('examples and boards strings', () => {
  it('same keys, filled, same placeholders, Arabic in both Arabic sets', () => {
    const keys = Object.keys(XEN) as (keyof typeof XEN)[];
    expect(Object.keys(XAR).sort()).toEqual([...keys].sort());
    expect(Object.keys(XMSA).sort()).toEqual([...keys].sort());
    for (const k of keys) for (const set of [XAR, XMSA]) {
      expect(set[k].trim().length, k).toBeGreaterThan(0);
      expect(ph(set[k]), k).toBe(ph(XEN[k]));
      if (!/^(bdSpecs|catAvr|catRpi)$/.test(k)) expect(set[k], k).toMatch(ARABIC);
    }
  });
  it('MSA has no Egyptian-only words and mostly differs from Egyptian', () => {
    const keys = Object.keys(XEN) as (keyof typeof XEN)[];
    for (const k of keys) expect(XMSA[k], k).not.toMatch(EGYPTIAN_ONLY);
    expect(keys.filter((k) => XMSA[k] !== XAR[k]).length / keys.length).toBeGreaterThan(0.5);
  });
  it('every example has an Egyptian and an MSA description that keep its part numbers and values', () => {
    for (const d of DEMO_PROJECTS) {
      for (const [name, set] of [['AR', DEMO_DESC_AR], ['MSA', DEMO_DESC_MSA]] as const) {
        const t = set[d.id];
        expect(t, `${name} ${d.id}`).toBeTruthy();
        expect(t).toMatch(ARABIC);
        for (const tok of techTokens(d.description)) expect(t, `${name} ${d.id} keeps ${tok}`).toContain(tok);
      }
      expect(DEMO_DESC_MSA[d.id]).not.toMatch(EGYPTIAN_ONLY);
      expect(DEMO_DESC_MSA[d.id]).not.toBe(DEMO_DESC_AR[d.id]);
    }
    expect(Object.keys(DEMO_DESC_AR).sort()).toEqual(DEMO_PROJECTS.map((d) => d.id).sort());
    expect(Object.keys(DEMO_DESC_MSA).sort()).toEqual(DEMO_PROJECTS.map((d) => d.id).sort());
  });
  it('makeXT fills values', () => {
    expect(makeXT('EN')('exCounts', 2, 5)).toBe('2 MCU · 5 Parts');
    expect(makeXT('MSA')('exParts', 3, 'a')).toBe(XMSA.exParts.replace('{0}', '3').replace('{1}', 'a'));
  });
});

describe('Examples page follows the UI language', () => {
  for (const lang of ['EN', 'AR', 'MSA'] as const) {
    const T = lang === 'MSA' ? XMSA : lang === 'AR' ? XAR : XEN;
    it(lang, () => {
      const h = mount(<ExamplesPage lang={lang} onOpenExample={() => {}} onOpenUserProject={() => {}} />);
      const txt = h.textContent ?? '';
      expect(txt).toContain(T.exChip); expect(txt).toContain(T.exSub); expect(txt).toContain(T.exOpenSample);
      expect(txt).toContain(T.catAnalog); expect(txt).toContain(T.exInspect); expect(txt).toContain(T.exSimulate);
      expect(txt).toContain(T.exCounts.replace('{0}', String(DEMO_PROJECTS[0].project.boards.length)).replace('{1}', String(DEMO_PROJECTS[0].project.components.length)));
      expect((h.querySelector('input.input') as HTMLInputElement).placeholder).toBe(T.exFilterPh);
      expect(h.querySelector('.site-scroll-page')?.getAttribute('dir')).toBe(lang === 'EN' ? null : 'rtl');
      if (lang !== 'EN') {
        expect(txt).not.toContain('READY-TO-RUN'); expect(txt).not.toContain('Inspect'); expect(txt).not.toContain('Beginner');
        expect(txt).toContain((lang === 'MSA' ? DEMO_DESC_MSA : DEMO_DESC_AR)[DEMO_PROJECTS[0].id]);
        expect(txt).not.toContain(DEMO_PROJECTS[0].description);
      } else expect(txt).toContain(DEMO_PROJECTS[0].description);
    });
  }
  it('the long sample button can wrap instead of being cut off (320px bug)', () => {
    // jsdom has no layout, so this checks the inline style that fixes the cut-off, not the pixels. The pixels are checked in the browser.
    const h = mount(<ExamplesPage lang="AR" onOpenExample={() => {}} onOpenUserProject={() => {}} />);
    const btn = [...h.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(XAR.exOpenSample)) as HTMLButtonElement;
    expect(btn.style.whiteSpace).toBe('normal');
    expect(btn.style.maxWidth).toBe('100%');
  });
  it('category filter still works on the English category value', () => {
    const h = mount(<ExamplesPage lang="MSA" onOpenExample={() => {}} onOpenUserProject={() => {}} />);
    const before = h.querySelectorAll('.showcase-card').length;
    const b = [...h.querySelectorAll('button')].find((x) => x.textContent === XMSA.catAnalog) as HTMLButtonElement;
    act(() => b.click());
    const after = h.querySelectorAll('.showcase-card').length;
    expect(after).toBe(DEMO_PROJECTS.filter((d) => d.category === 'Pure Analog SPICE').length);
    expect(after).toBeLessThan(before);
  });
});

describe('Boards page follows the UI language', () => {
  for (const lang of ['EN', 'AR', 'MSA'] as const) {
    const T = lang === 'MSA' ? XMSA : lang === 'AR' ? XAR : XEN;
    it(lang, () => {
      const h = mount(<BoardSimulatorsPage lang={lang} onLaunchBoard={() => {}} onOpenDatasheet={() => {}} />);
      const txt = h.textContent ?? '';
      expect(txt).toContain(T.bdChip); expect(txt).toContain(T.bdTitle.replace('{0}', String(MCU_CATALOG.length))); expect(txt).toContain(T.bdSub);
      expect(txt).toContain(T.bdLaunch); expect(txt).toContain(T.bdDatasheet); expect(txt).toContain(T.fAll);
      expect((h.querySelector('input.input') as HTMLInputElement).placeholder).toBe(T.bdSearchPh);
      expect(h.querySelector('.site-scroll-page')?.getAttribute('dir')).toBe(lang === 'EN' ? null : 'rtl');
      if (lang !== 'EN') { expect(txt).not.toContain('Launch Simulator'); expect(txt).not.toContain('SUPPORTED HARDWARE'); }
    });
  }
});
