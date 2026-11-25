import React from 'react';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveCompDef, renderSdkArt, registerPartArt, findVariant } from '../parts/sdkRender';
import { partModuleToComponentDefinition } from '../parts/catalogAdapter';
import { definePart, type PartModule } from '../parts/sdk';
import type { TcsComponent } from '../types/circuit';

// A module with two real-world versions that keep the same pin ids but place them differently.
const mod: PartModule = definePart({
  part: {
    kind: 'demo-module',
    name: 'Demo module',
    partNumber: 'DEMO',
    category: 'Sensors',
    accuracy: 'visual-only',
    geometry: { width: 100, height: 60, pins: [
      { id: 'A', label: 'A', type: 'gpio', x: 0, y: 10, side: 'left' },
      { id: 'B', label: 'B', type: 'gpio', x: 0, y: 30, side: 'left' },
    ] },
    variants: [
      { id: 'one', label: 'Version one' },
      { id: 'two', label: 'Version two', pins: [
        { id: 'A', label: 'A', type: 'gpio', x: 0, y: 20, side: 'left' },
        { id: 'B', label: 'B', type: 'gpio', x: 0, y: 40, side: 'left' },
      ] },
    ],
    defaultVariant: 'one',
    source: { datasheetUrl: 'https://example.com/x.pdf' },
    views: { realistic: { id: 'demo-art' }, schematic: { id: 'ic-box' } },
  },
});
const lookup = (k: string) => (k === 'demo-module' ? mod : undefined);
const comp = (variantId?: string): TcsComponent => ({ id: 'c1', kind: 'demo-module', x: 0, y: 0, rotation: 0, props: variantId ? { variantId } : {} } as TcsComponent);

describe('SDK variants', () => {
  const def = partModuleToComponentDefinition(mod);
  it('the picker gets a "Module" select listing every version, default first', () => {
    const c = def.interactiveControls?.find((x) => x.key === 'variantId');
    expect(c?.kind).toBe('select');
    expect(c?.options).toEqual(['Version one', 'Version two']);
    expect(def.defaultProps.variantId).toBe('Version one');
  });
  it('a part with one version gets no picker', () => {
    const single = definePart({ part: { ...mod.part, variants: [{ id: 'only', label: 'Only' }], defaultVariant: 'only' } });
    expect(partModuleToComponentDefinition(single).interactiveControls?.some((x) => x.key === 'variantId') ?? false).toBe(false);
  });
  it('finds a version by id or by its label', () => {
    expect(findVariant(mod.part, 'two')?.id).toBe('two');
    expect(findVariant(mod.part, 'Version two')?.id).toBe('two');
    expect(findVariant(mod.part, 'nope')?.id).toBe('one');
  });
  it('resolveCompDef moves the pins to the chosen version and keeps ids', () => {
    const d2 = resolveCompDef(comp('Version two'), def, lookup);
    expect(d2.pins.map((p) => p.id)).toEqual(['A', 'B']);
    expect(d2.pins[0].y).toBe(20);
    expect(resolveCompDef(comp(), def, lookup).pins[0].y).toBe(10);
  });
  it('leaves non-SDK parts untouched (same object)', () => {
    const other: any = { ...def, kind: 'resistor' };
    expect(resolveCompDef({ ...comp(), kind: 'resistor' } as TcsComponent, other, lookup)).toBe(other);
  });
});

describe('SDK art in the canvas', () => {
  const ctx = (variantId?: string, style: 'realistic' | 'schematic' = 'realistic') => ({ style, comp: comp(variantId), def: partModuleToComponentDefinition(mod), props: {}, state: {}, selected: false });
  it('returns null (legacy drawing) when no art is registered for the part', () => {
    expect(renderSdkArt(ctx(), lookup)).toBeNull();
  });
  it('draws with the registered art, passes the chosen version, and keeps the pin signature', () => {
    registerPartArt('demo-art', 'realistic', ({ variant }) => React.createElement('g', { 'data-v': variant?.id }));
    const node = renderSdkArt(ctx('Version two'), lookup);
    expect(node).not.toBeNull();
    expect(renderToStaticMarkup(node as React.ReactElement)).toContain('data-v="two"');
  });
});

describe('canvas wiring is small and SDK-only', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'CircuitCanvas.tsx'), 'utf8');
  it('uses the version-aware definition wherever component pins are placed', () => {
    expect((src.match(/resolveCompDef\(/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it('asks the SDK for art before the legacy renderers', () => {
    expect(src).toMatch(/renderSdkArt\(/);
  });
});
