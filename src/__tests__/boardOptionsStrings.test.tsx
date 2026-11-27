// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { BEN, BAR, BMSA, makeBT, isolateLatin } from '../services/boardOptionsStrings';
import { BoardOptionsModal } from '../components/EditorExtraModals';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { AboutPage } from '../pages/AboutPage';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ARABIC = /[\u0600-\u06FF]/;
const def = { ...getBoardDefinition('esp32-s3'), camera: { sensor: 'OV2640' } } as never;
const board = { id: 'b1', boardKind: 'esp32-s3', languageMode: 'arduino', serialBaudRate: 115200, camera: { source: 'pattern' } } as never;
const mount = (lang: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(
    <BoardOptionsModal board={board} boardDef={def} canDelete lang={lang} onUpdateBoard={() => {}} onOpenSdkConfig={() => {}} onOpenHexUpload={() => {}} onDeleteBoard={() => {}} onClose={() => {}} />,
  ));
  return host;
};
const ENGLISH_LABELS = ['Board Settings', 'Label', 'Family', 'I/O voltage', 'Pins', 'Test pattern', 'A picture I upload', 'Language / Runtime Mode', 'Serial UART Baud Rate', 'Open ESP-IDF sdkconfig', 'Remove Board', 'source code'];
const FUTURE_EGYPTIAN = ['هرفعها', 'هتشوف', 'هيشتغل'];

describe('Board Settings strings', () => {
  it('same keys, filled, same placeholders; Arabic in both Arabic sets; MSA has no Egyptian-only words and differs from Egyptian', () => {
    const keys = Object.keys(BEN) as (keyof typeof BEN)[];
    expect(Object.keys(BAR).sort()).toEqual([...keys].sort());
    expect(Object.keys(BMSA).sort()).toEqual([...keys].sort());
    for (const k of keys) for (const set of [BAR, BMSA]) {
      expect(set[k].trim().length, k).toBeGreaterThan(0);
      expect((set[k].match(/\{\d\}/g) ?? []).join(), k).toBe((BEN[k].match(/\{\d\}/g) ?? []).join());
      if (!/^(flash|ram|baudUnit|firmware|flashExt)$/.test(k)) expect(set[k], k).toMatch(ARABIC);
    }
    for (const k of keys) expect(BMSA[k], k).not.toMatch(EGYPTIAN_ONLY);
    expect(keys.filter((k) => BMSA[k] !== BAR[k]).length).toBeGreaterThan(keys.length / 2);
  });
  it('technical words stay English in both Arabic sets', () => {
    for (const set of [BAR, BMSA]) {
      expect(set.sdkconfig).toContain('ESP-IDF sdkconfig'); expect(set.flashExt).toBe('.HEX / .BIN');
      expect(set.baud).toContain('Serial UART'); expect(set.firmware).toBe('Firmware');
    }
  });
  it('makeBT fills the placeholder', () => { expect(makeBT('MSA')('title', 'b1')).toBe(BMSA.title.replace('{0}', 'b1')); });
  for (const lang of ['AR', 'MSA'] as const) {
    it(`window is Arabic in ${lang}, RTL, with English values left-to-right`, () => {
      const h = mount(lang); const txt = h.textContent ?? ''; const T = makeBT(lang);
      for (const w of ENGLISH_LABELS) expect(txt, w).not.toContain(w);
      expect(txt).toContain(T('label')); expect(txt).toContain(T('remove')); expect(txt).toContain(T('baud')); expect(txt).toContain(T('camPattern'));
      expect(h.querySelector('.modal-card')?.getAttribute('dir')).toBe('rtl');
      expect(h.querySelector('[dir="ltr"][lang="en"]')?.textContent).toContain('MHz');
      for (const b of h.querySelectorAll('.mono')) expect(b.closest('[dir="ltr"]') ?? b.getAttribute('dir'), b.textContent ?? '').toBeTruthy();
      expect(h.querySelector('span.mono[dir="ltr"]')?.textContent).toBe('esp_camera_init()');
    });
  }
  it('English window is unchanged and not RTL', () => {
    const h = mount('EN'); const txt = h.textContent ?? '';
    for (const w of ['Board Settings', 'Family', 'Remove Board', 'Serial UART Baud Rate']) expect(txt).toContain(w);
    expect(h.querySelector('.modal-card')?.getAttribute('dir')).toBeNull();
  });
});

describe('Board Settings bidi and wording fixes', () => {
  for (const lang of ['AR', 'MSA'] as const) {
    it(`${lang}: the .HEX / .BIN part of the flash button is its own LTR isolate and the board id is isolated in the title`, () => {
      const h = mount(lang);
      const btn = [...h.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('.HEX')) as HTMLButtonElement;
      const span = btn.querySelector('span[dir="ltr"]') as HTMLElement;
      expect(span.textContent).toBe('.HEX / .BIN');
      expect((btn.textContent ?? '').replace(span.textContent ?? '', '')).not.toMatch(/[.A-Za-z]/);
      expect(h.querySelector('.modal-header b')?.textContent).toContain('\u2066b1\u2069');
    });
  }
  it('MSA says upload, not download, and the camera labels pass the Egyptian-only list incl. future verbs', () => {
    expect(BMSA.flashFile).toBe('رفع ملف'); expect(BMSA.flashFile).not.toContain('تحميل');
    for (const w of FUTURE_EGYPTIAN) expect(` ${w} `).toMatch(EGYPTIAN_ONLY);
    for (const k of ['camera', 'camPattern', 'camImage', 'camWebcam', 'camNote1', 'camNote2'] as const) expect(BMSA[k], k).not.toMatch(EGYPTIAN_ONLY);
  });
  for (const src of ['image', 'webcam'] as const) for (const lang of ['AR', 'MSA'] as const) {
    it(`${lang} with camera source ${src}: no bare English run outside an LTR element`, () => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const b = { id: 'b1', boardKind: 'esp32-s3', languageMode: 'arduino', serialBaudRate: 115200, camera: { source: src } } as never;
      act(() => createRoot(host).render(<BoardOptionsModal board={b} boardDef={def} canDelete lang={lang} onUpdateBoard={() => {}} onOpenSdkConfig={() => {}} onOpenHexUpload={() => {}} onDeleteBoard={() => {}} onClose={() => {}} />));
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const txt = (n.nodeValue ?? '').replace(/\u2066[^\u2069]*\u2069/g, '').trim();
        if (!/[A-Za-z]/.test(txt) || !ARABIC.test(txt)) continue;
        // a text node that mixes Arabic and English must be an allowed label: English words in it are technical terms kept on purpose
        expect(txt, 'mixed text node').toMatch(/Clock|Flash|RAM|Firmware|Serial UART|Baud Rate|ESP-IDF sdkconfig|OV2640|5V/);
      }
      if (src === 'image') expect(host.querySelector('input[type="file"]')).toBeTruthy();
    });
  }
});

describe('isolateLatin', () => {
  it('wraps each English word or code and leaves Arabic alone', () => {
    expect(isolateLatin('النسخة v1.5.2 (GPIO48)')).toBe('النسخة \u2066v1.5.2\u2069 (\u2066GPIO48\u2069)');
    expect(isolateLatin('الـ LED الملوّن')).toBe('الـ \u2066LED\u2069 الملوّن');
  });
  it('revision options are isolated in Arabic', () => {
    const h = mount('MSA'); const opt = h.querySelector('select[aria-label] option')?.textContent ?? '';
    expect(opt).toMatch(/\u2066[A-Za-z0-9.]+\u2069/);
  });
});

describe('About page banner and arrow', () => {
  const render = (lang: string) => {
    const host = document.createElement('div'); document.body.appendChild(host);
    act(() => createRoot(host).render(<AboutPage lang={lang} onNavigate={() => {}} onOpenUserProject={() => {}} />));
    return host;
  };
  it('the whole banner text passes the Egyptian-only purity check in MSA, and the list catches the old words', () => {
    const msa = render('MSA'); const banner = msa.querySelector('button.btn-success')?.closest('div')?.parentElement?.textContent ?? msa.textContent ?? '';
    expect(banner).toContain('وليس مجلدًا');
    expect(msa.textContent ?? '').not.toMatch(EGYPTIAN_ONLY);
    for (const w of ['تقدر', 'تفتحها', 'تشغّلها']) expect(` ${w} `).toMatch(EGYPTIAN_ONLY);
  });
  it('the Studio Editor arrow flips in Arabic and not in English', () => {
    const arrow = (lang: string) => ([...render(lang).querySelectorAll('button')].find((b) => /Studio|الاستوديو/.test(b.textContent ?? '') && b.querySelector('svg')) as HTMLElement).querySelector('svg') as SVGElement;
    expect(arrow('AR').style.transform).toBe('scaleX(-1)'); expect(arrow('MSA').style.transform).toBe('scaleX(-1)'); expect(arrow('EN').style.transform).toBe('');
  });
});
