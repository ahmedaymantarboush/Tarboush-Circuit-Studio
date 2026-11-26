import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { SchematicSymbol } from '../components/SchematicSymbol';

const symbol = (kind: string) => {
  const def: any = COMPONENT_CATALOG.find((c) => c.kind === kind);
  const comp: any = { id: kind, kind, x: 0, y: 0, rotation: 0, props: {} };
  return renderToStaticMarkup(React.createElement(SchematicSymbol as any, { comp, def, props: {}, state: {}, selected: false, onUpdateProp: () => {} }));
};

describe('MOSFET schematic symbols', () => {
  const nKind = COMPONENT_CATALOG.find((c) => c.behavior === 'mosfet-n')!.kind;
  it('the P-channel IRF9540 draws the P arrow (pointing at the channel) and the N-channel part draws the N arrow', () => {
    expect(symbol('mosfet-irf9540')).toMatch(/l 2 -5 l 4 3 z/);
    expect(symbol(nKind)).not.toMatch(/l 2 -5 l 4 3 z/);
    expect(symbol(nKind)).toMatch(/l -5 -1 l 2 -4 z/);
  });
});

describe('relay-2ch catalog entry', () => {
  const def: any = COMPONENT_CATALOG.find((c) => c.kind === 'relay-2ch');
  it('does not claim SPDT: it has COM and NO per channel and no NC pin, and exposes the active-low toggle with a default of false', () => {
    expect(def.pins.map((p: any) => p.id)).toEqual(['VCC', 'IN1', 'IN2', 'GND', 'COM1', 'NO1', 'COM2', 'NO2']);
    expect(def.description).not.toMatch(/SPDT/);
    expect(def.description).toMatch(/no NC pins/);
    expect(def.defaultProps.activeLow).toBe(false);
    expect(def.interactiveControls.some((c: any) => c.key === 'activeLow' && c.kind === 'toggle')).toBe(true);
  });
});
