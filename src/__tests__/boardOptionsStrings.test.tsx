// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { BEN, BAR, BMSA, makeBT } from '../services/boardOptionsStrings';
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

describe('Board Settings strings', () => {
  it('same keys, filled, same placeholders; Arabic in both Arabic sets; MSA has no Egyptian-only words and differs from Egyptian', () => {
    const keys = Object.keys(BEN) as (keyof typeof BEN)[];
    expect(Object.keys(BAR).sort()).toEqual([...keys].sort());
    expect(Object.keys(BMSA).sort()).toEqual([...keys].sort());
    for (const k of keys) for (const set of [BAR, BMSA]) {
      expect(set[k].trim().length, k).toBeGreaterThan(0);
      expect((set[k].match(/\{\d\}/g) ?? []).join(), k).toBe((BEN[k].match(/\{\d\}/g) ?? []).join());
      if (!/^(flash|ram|baudUnit|firmware)$/.test(k)) expect(set[k], k).toMatch(ARABIC);
    }
    for (const k of keys) expect(BMSA[k], k).not.toMatch(EGYPTIAN_ONLY);
    expect(keys.filter((k) => BMSA[k] !== BAR[k]).length).toBeGreaterThan(keys.length / 2);
  });
  it('technical words stay English in both Arabic sets', () => {
    for (const set of [BAR, BMSA]) {
      expect(set.sdkconfig).toContain('ESP-IDF sdkconfig'); expect(set.flashFile).toContain('.HEX / .BIN');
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
