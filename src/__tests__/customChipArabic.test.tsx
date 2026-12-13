// The custom chip builder is opened from the toolbar and a person builds a part in it. The chrome speaks the chosen
// language; the template names, part numbers and the C source the templates ship with stay as written, because they are
// the parts themselves - and the description the builder writes into a saved chip is stored data, not chrome.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CustomChipModal } from '../components/CustomChipModal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const mount = (lang?: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(
    <CustomChipModal onSaveCustomChip={() => {}} onPlaceOnCanvas={() => {}} lang={lang} onClose={() => {}} />,
  ));
  return host;
};

describe('the custom chip builder speaks the chosen language', () => {
  it('English chrome in EN', () => {
    const h = mount();
    expect(h.textContent).toContain('Custom Chip Builder (.chip.json + C / Logic Definition)');
    expect(h.textContent).toContain('Chip Templates');
    expect(h.textContent).toContain('Chip Name');
    expect(h.textContent).toContain('Part ID');
    expect(h.textContent).toContain('Save to My Chips');
    expect(h.textContent).toContain('Build & Place Custom Chip on Canvas');
  });

  it('Egyptian chrome in AR, with the templates kept as written', () => {
    const h = mount('AR');
    expect(h.textContent).toContain('بناء شيب مخصص');
    expect(h.textContent).toContain('قوالب الشيب');
    expect(h.textContent).toContain('اسم الشيب');
    expect(h.textContent).toContain('رقم القطعة');
    expect(h.textContent).toContain('احفظ في الشيب بتاعتي');
    expect(h.textContent).toContain('ابني الشيب المخصص وحطه على الكانفس');
    // the templates themselves are parts, not chrome
    expect(h.textContent).toContain('CHIP-XOR');
    expect(h.textContent).toContain('Custom XOR Gate IC');
    expect(h.textContent).not.toContain('Chip Templates');
    expect(h.textContent).not.toContain('Save to My Chips');
  });

  it('MSA chrome in MSA', () => {
    const h = mount('MSA');
    expect(h.textContent).toContain('منشئ الشرائح المخصصة');
    expect(h.textContent).toContain('قوالب الشرائح');
    expect(h.textContent).toContain('حفظ في شرائحي');
    expect(h.textContent).not.toContain('Chip Templates');
  });

  it('both editor labels are Arabic in AR and English in EN', () => {
    const ar = mount('AR');
    expect(ar.textContent).toContain('chip.json (بيان الأطراف)');
    expect(ar.textContent).toContain('chip.c (كود C أو المنطق)');
    document.body.innerHTML = '';
    const en = mount();
    expect(en.textContent).toContain('chip.json (Pin Manifest)');
    expect(en.textContent).toContain('chip.c (C / Logic Implementation)');
  });

  it('the C source of the selected template is still shown as written', () => {
    const h = mount('AR');
    const area = [...h.querySelectorAll('textarea')].find((t) => t.value.includes('tarboush-chip.h'));
    expect(area).toBeTruthy();
    expect(area?.className).toContain('mono');
  });
});
