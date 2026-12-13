// The two modals a person opens first - the component picker and the library manager - speak the chosen language in their
// chrome and keep the part and library names as written. The search box says what it matches instead of inviting a search
// that cannot work: the index holds the English names and part numbers, so an Arabic query matches nothing.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { ComponentPickerModal } from '../components/ComponentPickerModal';
import { LibraryManagerModal } from '../components/LibraryManagerModal';
import type { TcsBoard } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const mount = (el: React.ReactElement) => { const host = document.createElement('div'); document.body.appendChild(host); act(() => createRoot(host).render(el)); return host; };

const picker = (lang?: string) =>
  mount(
    <ComponentPickerModal
      lang={lang}
      components={COMPONENT_CATALOG}
      onAddComponent={() => {}}
      onAddBoard={() => {}}
      onEditComponent={() => {}}
      onCreateNewComponent={() => {}}
      onOpenDatasheet={() => {}}
      onClose={() => {}}
    />
  );

const board = { id: 'esp32-s3-devkit', libraries: [] } as unknown as TcsBoard;
const library = (lang?: string) =>
  mount(
    <LibraryManagerModal
      board={board}
      lang={lang}
      onToggleLibrary={() => {}}
      onUploadCustomLibrary={() => {}}
      onClose={() => {}}
    />
  );

describe('the picker speaks the chosen language and keeps the part names', () => {
  it('English chrome in EN', () => {
    const h = picker();
    expect(h.textContent).toContain('Component & MCU Picker');
    expect(h.textContent).toContain('All Categories');
    expect(h.querySelector('input')!.getAttribute('placeholder')).toContain('Search components');
  });
  it('Egyptian chrome in AR, and the part names stay as written', () => {
    const h = picker('AR');
    expect(h.textContent).toContain('اختيار القطع والبوردات');
    expect(h.textContent).toContain('ضيف');
    expect(h.textContent).toContain('كل الأقسام');
    // the catalog data is not translated: a resistor is a resistor
    expect(h.textContent).toContain(COMPONENT_CATALOG[0].name);
    expect(h.textContent).not.toContain('All Categories');
  });
  it('MSA chrome in MSA', () => {
    const h = picker('MSA');
    expect(h.textContent).toContain('اختيار المكوّنات واللوحات');
    expect(h.textContent).toContain('أضف');
  });
  it('the MSA search box names the part number too, and neither table invites a pin number', () => {
    const msa = picker('MSA').querySelector('input')!.getAttribute('placeholder')!;
    expect(msa).toContain('رقم المكوّن');
    // the index has no pin number in it: name, part number, description and kind only
    const ar = picker('AR').querySelector('input')!.getAttribute('placeholder')!;
    expect(ar).not.toContain('رقم الرجل');
    expect(msa).not.toContain('رقم الطرف');
  });
  it('the Arabic search box says it matches the English name or the part number', () => {
    const ph = picker('AR').querySelector('input')!.getAttribute('placeholder')!;
    expect(ph).toContain('ابحث بالاسم الإنجليزي أو رقم القطعة');
    expect(ph).not.toContain('Search components');
  });
  it('counts are isolated inside the Arabic title so they read in the Arabic order', () => {
    const title = picker('AR').textContent!;
    expect(title).toContain('\u2068' + COMPONENT_CATALOG.length + '\u2069');
  });
});

describe('the library manager speaks the chosen language and keeps the library names', () => {
  it('English chrome in EN', () => {
    const h = library();
    expect(h.textContent).toContain('Library Manager');
    expect(h.textContent).toContain('Install');
    expect(h.textContent).toContain('Adafruit PN532');
  });
  it('Egyptian chrome in AR, and the library and vendor names stay as written', () => {
    const h = library('AR');
    expect(h.textContent).toContain('مدير المكتبات');
    expect(h.textContent).toContain('سطّب');
    expect(h.textContent).toContain('ارفع مكتبة');
    expect(h.textContent).toContain('Adafruit PN532');
    expect(h.textContent).toContain('Adafruit');
    expect(h.textContent).not.toContain('Library Manager');
  });
  it('the Arabic search box says it matches the name or the description as written', () => {
    const ph = library('AR').querySelector('input')!.getAttribute('placeholder')!;
    expect(ph).toContain('ابحث باسم المكتبة أو وصفها');
    expect(ph).not.toContain('Search Arduino');
  });
});
