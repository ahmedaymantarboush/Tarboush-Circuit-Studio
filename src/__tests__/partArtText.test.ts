import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { getRealisticArt } from '../components/PartArt';
import { SchematicSymbol } from '../components/SchematicSymbol';

// Bug: titles and pin labels on module art were cut off at the board edge or ran under other drawings.
const KINDS = ['inmp441', 'max98357a', 'pn532-nfc', 'ntag215-card', 'mpu6050', 'microsd-module', 'ds3231-rtc', 'vibration-motor-rcd1027', 'perfboard-12x7'];
const CHAR = 0.62; // generous monospace advance (bold fallback fonts run wide)

type Box = { text: string; x0: number; x1: number; y0: number; y1: number };
function textBoxes(html: string): Box[] {
  const out: Box[] = [];
  for (const m of html.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
    const a = m[1];
    const num = (n: string) => Number(new RegExp(`\\b${n}="([-\\d.]+)"`).exec(a)?.[1] ?? NaN);
    const anchor = /text-anchor="(\w+)"/.exec(a)?.[1] ?? 'start';
    const fs = num('font-size') || 8;
    const text = m[2].replace(/&amp;/g, '&');
    const w = text.length * fs * CHAR;
    const x = num('x'); const y = num('y');
    const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    out.push({ text, x0, x1: x0 + w, y0: y - fs, y1: y + 2 });
  }
  return out;
}
const art = (kind: string) => {
  const def: any = getComponentDefinition(kind, []);
  const comp: any = { id: kind, kind, x: 0, y: 0, rotation: 0, props: {} };
  const el = getRealisticArt({ comp, def, props: { uid: '04A1B2C3D4E5F6' }, state: {}, selected: false, onUpdateProp: () => {} });
  return { def, boxes: textBoxes(renderToStaticMarkup(el as React.ReactElement)) };
};

describe('part art text fits', () => {
  for (const k of KINDS) {
    it(`${k}: every label stays inside the part`, () => {
      const { def, boxes } = art(k);
      for (const b of boxes) {
        expect(b.x0, `${b.text} left`).toBeGreaterThanOrEqual(0);
        expect(b.x1, `${b.text} right (${Math.round(b.x1)} > ${def.width})`).toBeLessThanOrEqual(def.width);
      }
    });
    it(`${k}: labels do not run into each other`, () => {
      const { boxes } = art(k);
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const hit = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(hit, `"${a.text}" overlaps "${b.text}"`).toBe(false);
      }
    });
  }
  it('DS3231 24C32 label fits inside its chip', () => {
    const def: any = getComponentDefinition('ds3231-rtc', []);
    const comp: any = { id: 'x', kind: 'ds3231-rtc', x: 0, y: 0, rotation: 0, props: {} };
    const html = renderToStaticMarkup(getRealisticArt({ comp, def, props: {}, state: {}, selected: false, onUpdateProp: () => {} }) as React.ReactElement);
    const b = textBoxes(html).find((x) => x.text === '24C32')!;
    const chips = [...html.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" rx="2"/g)].map((m) => ({ x0: +m[1], x1: +m[1] + +m[3] }));
    const chip = chips.find((c) => b.x0 + 2 >= c.x0 - 20 && (b.x0 + b.x1) / 2 >= c.x0 && (b.x0 + b.x1) / 2 <= c.x1)!;
    expect(chip).toBeDefined();
    expect(b.x0).toBeGreaterThanOrEqual(chip.x0);
    expect(b.x1).toBeLessThanOrEqual(chip.x1);
  });
  it('INMP441 pin labels end before the microphone drawing starts', () => {
    const { boxes } = art('inmp441');
    const pins = boxes.filter((b) => !/INMP441|MEMS/.test(b.text));
    expect(pins.length).toBeGreaterThan(4);
    for (const b of pins) expect(b.x1, b.text).toBeLessThan(52);
  });
});

describe('schematic symbol text fits', () => {
  const SYMBOL_KINDS = [...KINDS, 'oled-sh1106-i2c', 'neopixel-single', 'pushbutton', 'pushbutton-reset'];
  const sym = (kind: string) => {
    const def: any = getComponentDefinition(kind, []);
    const comp: any = { id: kind, kind, x: 0, y: 0, rotation: 0, props: {} };
    const html = renderToStaticMarkup(React.createElement(SchematicSymbol, { comp, def, props: { uid: '04A1B2C3D4E5F6' }, state: {}, selected: false, onUpdateProp: () => {} } as any));
    // single glyphs (the M in a motor circle) sit in transformed groups, so their x here is not absolute
    // label texts inherit anchor and size from their parent <g>: copy them down so the measuring helper sees them
    const flat = html.replace(/<g ([^>]*text-anchor="\w+"[^>]*)>([\s\S]*?)<\/g>/g, (_m, a: string, inner: string) => { const anc = /text-anchor="(\w+)"/.exec(a)![0]; const fsz = /font-size="[\d.]+"/.exec(a)?.[0] ?? ''; return `<g>${inner.replace(/<text /g, `<text ${anc} ${fsz} `)}</g>`; });
    return { def, boxes: textBoxes(flat).filter((b) => b.text.length > 1) };
  };
  for (const k of SYMBOL_KINDS) {
    it(`${k} symbol: labels inside the part, none overlapping`, () => {
      const { def, boxes } = sym(k);
      for (const b of boxes) {
        expect(b.x0, `${b.text} left`).toBeGreaterThanOrEqual(-1);
        expect(b.x1, `${b.text} right (${Math.round(b.x1)} > ${def.width})`).toBeLessThanOrEqual(def.width + 1);
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, `"${a.text}" overlaps "${b.text}"`).toBe(false);
      }
    });
  }
});
