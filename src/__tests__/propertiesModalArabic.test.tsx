// The properties dialog opens on a double-click, in the middle of a demo, in whatever language the toolbar is in. The
// chrome speaks that language; the part name, the part number, the pin labels and the catalog's own property labels stay
// as written, because a resistor is a resistor in both languages.
//
// Every case here dies if its line goes back to an English literal: each Arabic expectation names a word the English
// table does not contain, and each English case names the word the Arabic table does not contain.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { PropertiesModal } from '../components/PropertiesModal';
import type { CircuitTelemetry, ComponentDefinition } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const telemetry = { componentStates: {}, nodeVoltages: {} } as unknown as CircuitTelemetry;
const comp = { id: 'R1', rotation: 0 } as unknown as Parameters<typeof PropertiesModal>[0]['comp'];

// A part the simulator knows: getPropertyFields gives it a resistance field, so the adjustable branch renders, and it
// carries one pin, so the live-simulation block renders too (its heading is the one string only that block holds).
const resistor = {
  name: 'Resistor', partNumber: 'R-1/4W', kind: 'resistor', behavior: 'resistor', pins: [{ id: 'p1', label: '1' }], defaultProps: {},
} as unknown as ComponentDefinition;

// A part with no behavior the table knows and no interactive controls: the "nothing to adjust" branch renders.
const blank = {
  name: 'Mystery', partNumber: 'X-1', kind: 'custom', behavior: 'none', pins: [], defaultProps: {},
} as unknown as ComponentDefinition;

const mount = (def: ComponentDefinition, lang?: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(
    <PropertiesModal
      comp={comp}
      def={def}
      telemetry={telemetry}
      onUpdateProp={() => {}}
      onUpdateComp={() => {}}
      onEditDefinition={() => {}}
      onOpenDatasheet={() => {}}
      onClose={() => {}}
      lang={lang}
    />,
  ));
  return host;
};

describe('the properties dialog speaks the chosen language', () => {
  it('English chrome in EN', () => {
    const h = mount(resistor);
    expect(h.textContent).toContain('Label');
    expect(h.textContent).toContain('Rotation');
    expect(h.textContent).toContain('Live simulation');
    expect(h.textContent).toContain('Datasheet');
    expect(h.textContent).toContain('Edit definition');
    expect(h.querySelector('.modal-header button')?.getAttribute('title')).toBe('Close');
  });

  it('Egyptian chrome in AR, with the part name and number kept as written', () => {
    const h = mount(resistor, 'AR');
    expect(h.textContent).toContain('الاسم');
    expect(h.textContent).toContain('الدوران');
    expect(h.textContent).toContain('محاكاة حيّة');
    expect(h.textContent).toContain('الداتاشيت');
    expect(h.textContent).toContain('عدّل التعريف');
    expect(h.textContent).toContain('Resistor');
    expect(h.textContent).toContain('R-1/4W');
    expect(h.textContent).not.toContain('Live simulation');
    expect(h.textContent).not.toContain('Edit definition');
    expect(h.querySelector('.modal-header button')?.getAttribute('title')).toBe('اقفل');
  });

  it('MSA chrome in MSA', () => {
    const h = mount(resistor, 'MSA');
    expect(h.textContent).toContain('تعديل التعريف');
    expect(h.textContent).toContain('ورقة البيانات');
    expect(h.textContent).toContain('محاكاة حيّة');
    expect(h.textContent).not.toContain('Edit definition');
  });

  it('the rotate button carries its Arabic title, not a bare "Rotate 90°"', () => {
    const h = mount(resistor, 'AR');
    const titles = [...h.querySelectorAll('button')].map((b) => b.getAttribute('title'));
    expect(titles).toContain('لُف 90°');
    expect(titles).not.toContain('Rotate 90°');
  });


  // This case pins the attribute, and nothing more. It is not a claim that the render reorders anything: as the span
  // stands, both halves are one left-to-right run and rtl leaves them alone (measured in headless Chrome, with the
  // attribute and without, identical apart from sub-pixel glyph placement). The attribute is a guard for the day a half
  // becomes an isolated run, which is the shape where rtl does put R1 first.
  it('the part number line carries dir="ltr" as a guard, and it is the only marked span in the dialog', () => {
    const h = mount(resistor, 'AR');
    const line = [...h.querySelectorAll('span')].find((s) => s.textContent === 'R-1/4W · R1');
    expect(line?.getAttribute('dir')).toBe('ltr');
    expect([...h.querySelectorAll('span')].filter((s) => s.getAttribute('dir') === 'ltr')).toHaveLength(1);
  });

  it('the "nothing to adjust" line is Arabic in AR and English in EN', () => {
    expect(mount(blank, 'AR').textContent).toContain('القطعة دي ملهاش خصائص محاكاة تتظبط.');
    document.body.innerHTML = '';
    expect(mount(blank).textContent).toContain('This part has no adjustable simulation properties.');
  });
});
