// The build dialog is where the demo has to hold up: a person presses "ابني وشغّل" in an Arabic toolbar and lands here. The
// chrome speaks the chosen language; the command, the paths and the version stay as the machine reports them.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { IdfBuildModal } from '../components/IdfBuildModal';
import { ArduinoBuildModal } from '../components/ArduinoBuildModal';
import { consentLines } from '../services/idfClient';
import { makePK } from '../services/modalStrings';
import { runningLine, stateLine } from '../services/idfStream';
import type { BoardDefinition } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const board = { id: 'esp32-s3-devkit', kind: 'esp32-s3', revision: 1 } as unknown as BoardDefinition;
const mount = (lang?: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(
    <IdfBuildModal folder="my-blinky" lang={lang} boardDef={board} onLoad={() => {}} onClose={() => {}} />
  ));
  return host;
};

describe('the ESP-IDF build dialog speaks the chosen language', () => {
  it('English chrome in EN', () => {
    const h = mount();
    expect(h.textContent).toContain('Build with your ESP-IDF');
    expect(h.textContent).toContain('Check ESP-IDF');
    expect(h.textContent).toContain('Close');
  });
  it('Egyptian chrome in AR, with the project name kept as written', () => {
    const h = mount('AR');
    expect(h.textContent).toContain('ابني بالـ');
    expect(h.textContent).toContain('افحص');
    expect(h.textContent).toContain('أو ابني مجلد على الجهاز ده');
    expect(h.textContent).toContain('my-blinky');
    expect(h.textContent).not.toContain('Check ESP-IDF');
  });
  it('MSA chrome in MSA', () => {
    const h = mount('MSA');
    expect(h.textContent).toContain('ابنِ باستخدام');
    expect(h.textContent).toContain('تحقّق من');
  });
});

describe('the lines the build panel prints during a run follow the language too', () => {
  it('stateLine and runningLine stay English with no language, as every existing caller reads them', () => {
    expect(stateLine('ok', null, 1234)).toBe('Build finished in 1 s.');
    expect(runningLine(null, 42)).toBe('Building… 42 bytes of output');
  });
  it('stateLine and runningLine answer in Arabic when given the language', () => {
    expect(stateLine('ok', null, 1234, 'AR')).toContain('البناء خلص');
    expect(stateLine('failed', null, null, 'AR')).toBe('البناء فشل.');
    expect(stateLine('killed', null, null, 'AR')).toContain('اتقتل');
    expect(runningLine(null, 42, 'AR')).toContain('بايت');
    expect(runningLine(null, 42, 'AR')).not.toContain('bytes');
  });
  it('consentLines names the folder, the version and the command in Arabic, and keeps idf.py build verbatim', () => {
    const lines = consentLines({ idfPath: '/opt/esp/idf', version: 'v5.2.1' } as never, 'my-blinky', 'AR');
    expect(lines[0]).toContain('/opt/esp/idf');
    expect(lines[0]).toContain('مجلد');
    expect(lines[1]).toContain('v5.2.1');
    expect(lines[2]).toContain('مجلد المشروع');
    expect(lines[2]).toContain('my-blinky');
    expect(lines[3]).toContain('idf.py build');
    expect(lines.join(' ')).not.toContain('ESP-IDF folder:');
  });
});

describe('the Arduino build dialog speaks the chosen language', () => {
  const arduino = (lang?: string) => {
    const host = document.createElement('div'); document.body.appendChild(host);
    act(() => createRoot(host).render(
      <ArduinoBuildModal boardDef={board} lang={lang} onLoad={() => {}} onClose={() => {}} />
    ));
    return host;
  };
  it('English chrome in EN', () => {
    const h = arduino();
    expect(h.textContent).toContain('Build a sketch for');
    expect(h.textContent).toContain('Board');
  });
  it('Egyptian chrome in AR', () => {
    const h = arduino('AR');
    expect(h.textContent).toContain('ابني سكيتش للـ');
    expect(h.textContent).toContain('البورد');
    expect(h.textContent).not.toContain('Build a sketch for');
  });
  it('MSA chrome in MSA', () => {
    const h = arduino('MSA');
    expect(h.textContent).toContain('ابنِ سكيتشاً من أجل');
    expect(h.textContent).toContain('اللوحة');
  });
});

describe('the shapes the dialog used to carry survive localisation', () => {
  it('the folder stays in monospace in both languages', () => {
    for (const lang of [undefined, 'AR', 'MSA']) {
      const host = mount(lang);
      const mono = [...host.querySelectorAll('b.mono')].map((b) => b.textContent);
      expect(mono, `lang=${lang}`).toContain('my-blinky');
    }
  });
  it('the Egyptian trust warning isolates CMake and sandbox, as the MSA table translates sandbox', () => {
    const ar = makePK('AR')('bldTrust');
    expect(ar).toContain('\u2066CMake\u2069');
    expect(ar).toContain('\u2066sandbox\u2069');
    const msa = makePK('MSA')('bldTrust');
    expect(msa).toContain('بيئة معزولة');
  });
  it('Toolchain is the same word in the label and the intro: left in Latin on purpose, because it is what people search for', () => {
    // the label lives in the Arduino dialog, the intro in the ESP-IDF one, so both are checked where they render
    // the whole label is one isolated run, so the trailing colon cannot take the paragraph direction and print as ":Toolchain"
    expect(makePK('AR')('ardToolchainLabel')).toBe('\u2066Toolchain:\u2069');
    expect(makePK('MSA')('ardToolchainLabel')).toBe('\u2066Toolchain:\u2069');
    expect(makePK(undefined)('ardToolchainLabel')).toBe('Toolchain:');
    const ar = mount('AR');
    expect(ar.textContent).toContain('إعدادات الـ');
    // and the Arabic word for it does not appear, so nobody reads two names three lines apart
    expect(ar.textContent).not.toContain('سلسلة الأدوات');
  });
});
