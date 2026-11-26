import React from 'react';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { getRegisteredPart } from '../parts/registry';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { renderSdkArt } from '../parts/sdkRender';
import type { TcsComponent } from '../types/circuit';

// Pin list: Arducam-style 20-pin OV2640 breakout (verified list from docs/notes/module-variants-pinout.md on p0/component-audit).
const EXPECTED = ['VCC', 'GND', 'SCL', 'SDATA', 'VSYNC', 'HREF', 'PCLK', 'XCLK', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0', 'RST', 'PWDN'];

describe('OV2640 camera breakout', () => {
  const mod = getRegisteredPart('ov2640-camera');
  it('is a registered SDK part with behavior attached by Simulation', () => {
    expect(mod).toBeDefined();
    expect(mod!.part.accuracy).toBe('generic-model'); // SCCB slave + frame source (p0/behavior-ov2640)
    expect(mod!.electrical).toMatchObject({ type: 'behavioral', bus: 'i2c', i2cAddress: 0x30 });
  });
  it('has the 20 breakout pins with unique ids, all inside the body', () => {
    const { width, height, pins } = mod!.part.geometry;
    expect(pins.map((p) => p.id).sort()).toEqual([...EXPECTED].sort());
    for (const p of pins) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(width); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(height); }
    expect(new Set(pins.map((p) => `${p.x},${p.y}`)).size).toBe(20);
  });
  it('shows in the part picker', () => {
    expect(getComponentDefinition('ov2640-camera', []).kind).toBe('ov2640-camera');
  });
  it('draws real-look and diagram art, in both cases with every pin label inside the part', () => {
    const def = getComponentDefinition('ov2640-camera', []);
    const comp = { id: 'c', kind: 'ov2640-camera', x: 0, y: 0, rotation: 0, props: {} } as TcsComponent;
    for (const style of ['realistic', 'schematic'] as const) {
      const node = renderSdkArt({ style, comp, def, props: {}, state: {}, selected: false });
      expect(node, style).not.toBeNull();
      const html = renderToStaticMarkup(node as React.ReactElement);
      for (const id of EXPECTED) expect(html, `${style} ${id}`).toContain(`>${id}<`);
      // width of each label (generous 0.62 em) must fit inside the body
      for (const m of html.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)) {
        const fs = Number(/font-size="([\d.]+)"/.exec(m[1])?.[1] ?? 8);
        const x = Number(/\bx="([-\d.]+)"/.exec(m[1])?.[1]);
        const anchor = /text-anchor="(\w+)"/.exec(m[1])?.[1] ?? 'start';
        const w = m[2].length * fs * 0.62;
        const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
        expect(x0, `${m[2]} left`).toBeGreaterThanOrEqual(0);
        expect(x0 + w, `${m[2]} right`).toBeLessThanOrEqual(def.width);
      }
    }
  });
  it('uses theme tokens for the diagram, no fixed ink colours', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'parts', 'ov2640-camera', 'art.tsx'), 'utf8');
    const schematic = src.slice(src.indexOf('schematic'));
    expect(schematic).toMatch(/var\(--sym-ink\)/);
    expect(schematic).not.toMatch(/#e2e8f0|#94a3b8|#7dd3fc/i);
  });
});
