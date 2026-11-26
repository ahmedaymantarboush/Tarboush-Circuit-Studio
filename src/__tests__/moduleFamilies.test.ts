import React from 'react';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { getRegisteredPart } from '../parts/registry';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { renderSdkArt } from '../parts/sdkRender';
import { familyOf, switchModule, MODULE_FAMILIES } from '../parts/moduleFamilies';
import type { TcsComponent, TcsProject } from '../types/circuit';

// Pin lists: verified header order from docs/notes/module-variants-pinout.md (branch p0/component-audit).
const LISTS: Record<string, string[]> = {
  'mpu6050-gy521': ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'],
  'ds3231-zs042': ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'],
  'pn532-elechouse': ['GND', 'VCC', 'SDA', 'SCL', 'SCK', 'MISO', 'MOSI', 'SS', 'VCC2', 'GND2', 'IRQ', 'RSTO'],
};

describe('module parts', () => {
  for (const [kind, ids] of Object.entries(LISTS)) {
    describe(kind, () => {
      const mod = getRegisteredPart(kind);
      it('is a registered SDK part with the verified pins in header order', () => {
        expect(mod).toBeDefined();
        expect(mod!.part.accuracy).toBe('generic-model'); // behavior attached by Simulation (p0/behavior-modules)
        expect(mod!.part.geometry.pins.map((p) => p.id)).toEqual(ids);
      });
      it('has a validation card and shows in the picker', () => {
        expect(fs.existsSync(path.resolve(__dirname, '..', '..', 'docs', 'validation', `${kind}.md`))).toBe(true);
        expect(getComponentDefinition(kind, []).kind).toBe(kind);
      });
      it('draws real-look and diagram art; every label fits inside the part', () => {
        const def = getComponentDefinition(kind, []);
        const comp = { id: 'c', kind, x: 0, y: 0, rotation: 0, props: {} } as TcsComponent;
        for (const style of ['realistic', 'schematic'] as const) {
          const node = renderSdkArt({ style, comp, def, props: {}, state: {}, selected: false });
          expect(node, style).not.toBeNull();
          const html = renderToStaticMarkup(node as React.ReactElement);
          const texts = [...html.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((m) => {
            const fs2 = Number(/font-size="([\d.]+)"/.exec(m[1])?.[1] ?? 8);
            const x = Number(/\bx="([-\d.]+)"/.exec(m[1])?.[1]);
            const y = Number(/\by="([-\d.]+)"/.exec(m[1])?.[1]);
            const anchor = /text-anchor="(\w+)"/.exec(m[1])?.[1] ?? 'start';
            const w = m[2].length * fs2 * 0.62;
            const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
            return { t: m[2], x0, x1: x0 + w, y0: y - fs2, y1: y + 2 };
          });
          for (const b of texts) { expect(b.x0, `${style} ${b.t} left`).toBeGreaterThanOrEqual(0); expect(b.x1, `${style} ${b.t} right`).toBeLessThanOrEqual(def.width); }
          for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
            const a = texts[i], b = texts[j];
            expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, `${style}: "${a.t}" overlaps "${b.t}"`).toBe(false);
          }
          if (style === 'schematic') { expect(html).toContain('var(--sym-ink)'); expect(html).not.toMatch(/#e2e8f0|#94a3b8|#7dd3fc/i); }
        }
      });
    });
  }
});

describe('module families', () => {
  it('lists the legacy part and the real module versions together', () => {
    expect(MODULE_FAMILIES.map((f) => f.members.map((m) => m.kind))).toEqual([
      ['mpu6050', 'mpu6050-gy521'],
      ['ds3231-rtc', 'ds3231-zs042'],
      ['pn532-nfc', 'pn532-elechouse'],
    ]);
    expect(familyOf('mpu6050-gy521')?.members).toHaveLength(2);
    expect(familyOf('resistor')).toBeUndefined();
  });
  const pins = (k: string) => getComponentDefinition(k, []).pins.map((p) => p.id);
  const project = (kind: string): TcsProject => ({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'x', boards: [], fileGroups: {}, activeBoardId: '',
    components: [{ id: 'm1', kind, x: 0, y: 0, rotation: 0, props: { accelX: 1 } } as TcsComponent, { id: 'r1', kind: 'resistor', x: 0, y: 0, rotation: 0, props: {} } as TcsComponent],
    wires: [
      { id: 'w1', from: { nodeId: 'm1', pinId: 'VCC' }, to: { nodeId: 'r1', pinId: 'A' } },
      { id: 'w2', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'm1', pinId: 'AD0' } },
      { id: 'w3', from: { nodeId: 'm1', pinId: 'XDA' }, to: { nodeId: 'r1', pinId: 'A' } },
      { id: 'w4', from: { nodeId: 'r1', pinId: 'A' }, to: { nodeId: 'r1', pinId: 'B' } },
    ],
  } as TcsProject);
  it('switching keeps wires whose pin ids exist and reports the dropped ones', () => {
    const r = switchModule(project('mpu6050-gy521'), 'm1', 'mpu6050', pins);
    expect(r.project.components.find((c) => c.id === 'm1')!.kind).toBe('mpu6050');
    expect(r.project.wires.map((w) => w.id)).toEqual(['w1', 'w4']);
    expect(r.dropped.map((d) => d.pinId).sort()).toEqual(['AD0', 'XDA']);
    expect(r.message).toMatch(/2 wires/);
    expect(r.message).toMatch(/AD0/);
    expect(r.message).toMatch(/XDA/);
  });
  it('keeps the part settings and moves nothing else', () => {
    const r = switchModule(project('mpu6050-gy521'), 'm1', 'mpu6050', pins);
    expect(r.project.components.find((c) => c.id === 'm1')!.props).toEqual({ accelX: 1 });
    expect(r.project.components.find((c) => c.id === 'r1')!.kind).toBe('resistor');
  });
  it('keeps everything and says nothing when all pins match', () => {
    const ok = switchModule({ ...project('mpu6050-gy521'), wires: [project('x').wires[0]] }, 'm1', 'mpu6050', pins);
    expect(ok.dropped).toEqual([]);
    expect(ok.message).toBe('');
  });
  it('refuses to switch to a kind outside the family', () => {
    const r = switchModule(project('mpu6050-gy521'), 'm1', 'ds3231-rtc', pins);
    expect(r.project.components.find((c) => c.id === 'm1')!.kind).toBe('mpu6050-gy521');
  });
});

describe('module picker is in the part panel', () => {
  const app = fs.readFileSync(path.resolve(__dirname, '..', 'App.tsx'), 'utf8');
  it('the part panel offers the family and tells the user which wires were removed', () => {
    expect(app).toMatch(/familyOf\(selectedComp\.kind\)/);
    expect(app).toMatch(/switchModule\(/);
    expect(app).toMatch(/showToast\(res\.message\)/);
  });
});
