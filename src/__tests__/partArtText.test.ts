import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { getRealisticArt } from '../components/PartArt';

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
  it('INMP441 pin labels end before the microphone drawing starts', () => {
    const { boxes } = art('inmp441');
    const pins = boxes.filter((b) => !/INMP441|MEMS/.test(b.text));
    expect(pins.length).toBeGreaterThan(4);
    for (const b of pins) expect(b.x1, b.text).toBeLessThan(52);
  });
});
