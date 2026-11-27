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
import { arForm, fillPlural, plainPlaceholders } from '../services/arPlural';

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

describe('f2 review fixes', () => {
  it('MSA wording is consistent: one word for code, microcontrollers, open in editor, diode, arpeggio', () => {
    const all = Object.values(XMSA).join(' ') + ' ' + Object.values(DEMO_DESC_MSA).join(' ');
    expect(all).not.toMatch(/الكود|معاينة الكود|فتحه/);
    expect(all).not.toContain('ثنائي حماية');
    expect(all).not.toContain('أرپيجيو');
    expect(XMSA.exOpenStudio).toBe('فتح في المحرر');
    expect(XMSA.bdTitle).toContain('المتحكمات الدقيقة');
    expect(XMSA.exFirmware).toContain('الشيفرة');
  });
  it('the Egyptian-only list catches Egyptian verbs in MSA descriptions', () => {
    for (const w of ['بينشر', 'بيشتغل', 'هات', 'لما']) expect(` ${w} `).toMatch(EGYPTIAN_ONLY);
  });
  it('the inspect window shows the MSA text, not the Egyptian one, with LTR English runs', () => {
    const h = mount(<ExamplesPage lang="MSA" onOpenExample={() => {}} onOpenUserProject={() => {}} />);
    const btn = [...h.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(XMSA.exInspect)) as HTMLButtonElement;
    act(() => btn.click());
    const card = h.querySelector('.modal-card') as HTMLElement;
    expect(card.getAttribute('dir')).toBe('rtl');
    expect(card.textContent).toContain(DEMO_DESC_MSA[DEMO_PROJECTS[0].id]);
    expect(card.textContent).not.toContain(DEMO_DESC_AR[DEMO_PROJECTS[0].id]);
    expect(card.querySelector('b')?.getAttribute('dir')).toBe('ltr');
    expect(card.querySelector('pre')?.getAttribute('dir')).toBe('ltr');
  });
  it('card title is LTR and the arrows flip in Arabic only', () => {
    for (const lang of ['AR', 'MSA'] as const) {
      const h = mount(<ExamplesPage lang={lang} onOpenExample={() => {}} onOpenUserProject={() => {}} />);
      expect(h.querySelector('.showcase-card h3')?.getAttribute('dir')).toBe('ltr');
      expect((h.querySelector('.showcase-card svg.lucide-arrow-right') as SVGElement).style.transform).toBe('scaleX(-1)');
    }
    const en = mount(<ExamplesPage lang="EN" onOpenExample={() => {}} onOpenUserProject={() => {}} />);
    expect((en.querySelector('.showcase-card svg.lucide-arrow-right') as SVGElement).style.transform).toBe('');
  });
  it('board name and spec line are LTR in Arabic', () => {
    const h = mount(<BoardSimulatorsPage lang="MSA" onLaunchBoard={() => {}} onOpenDatasheet={() => {}} />);
    const card = h.querySelector('.showcase-card') as HTMLElement;
    expect([...card.querySelectorAll('span[dir="ltr"]')].length).toBeGreaterThanOrEqual(2);
  });
  it('arForm and fillPlural edge cases', () => {
    const iso = (x: string) => x.replace(/[\u2066-\u2069]/g, '');
    expect(iso(arForm(0, 'a', 'b', 'c', 'd'))).toBe('0 d');
    expect(arForm(1, 'a', 'b', 'c', 'd')).toBe('a');
    expect(arForm(2, 'a', 'b', 'c', 'd')).toBe('b');
    expect(iso(arForm(10, 'a', 'b', 'c', 'd'))).toBe('10 c');
    expect(iso(arForm(11, 'a', 'b', 'c', 'd'))).toBe('11 d');
    const out = (n: number) => fillPlural('x {1|واحد|اثنان|عدة|كثير} {0}', ['p', n]).replace(/[\u2066-\u2069]/g, '');
    expect(out(1)).toBe('x واحد {0}'); expect(out(2)).toBe('x اثنان {0}');
    expect(out(3)).toBe('x 3 عدة {0}'); expect(out(11)).toBe('x 11 كثير {0}');
    expect(iso(fillPlural('{0|a|b|c|d}', ['abc']))).toBe('abc');
    expect(fillPlural('{0|a|b|c|d}', [undefined])).toBe('');
    expect(plainPlaceholders('{1|a|b|c|d} {0}')).toBe('{1} {0}');
  });
});

describe('inspect window open-in-editor arrow', () => {
  const arrowOf = (lang: 'AR' | 'MSA' | 'EN') => {
    const h = mount(<ExamplesPage lang={lang} onOpenExample={() => {}} onOpenUserProject={() => {}} />);
    const T = lang === 'MSA' ? XMSA : lang === 'AR' ? XAR : XEN;
    const open = [...h.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(T.exInspect)) as HTMLButtonElement;
    act(() => open.click());
    const btn = [...h.querySelectorAll('.modal-card button')].find((b) => (b.textContent ?? '').includes(T.exOpenStudio)) as HTMLButtonElement;
    return btn.querySelector('svg.lucide-arrow-right') as SVGElement;
  };
  it('is flipped in Egyptian and MSA and not flipped in English', () => {
    expect(arrowOf('AR').style.transform).toBe('scaleX(-1)');
    expect(arrowOf('MSA').style.transform).toBe('scaleX(-1)');
    expect(arrowOf('EN').style.transform).toBe('');
  });
});
