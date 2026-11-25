import { describe, expect, it } from 'vitest';
import React from 'react';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { getPinWorldXY } from '../components/CircuitCanvas';
import {
  ACCURACY_LABELS,
  fromComponentDefinition,
  pinGeometrySignature,
  resolvePartForRender,
  resolvePinLocal,
  resolvePinWorld,
  validatePartDefinition,
  type PartDefinition,
} from '../parts/partSchema';
import { getPartRenderer, renderPart, registerPartRenderer, type PartRenderContext } from '../parts/partRenderer';

const resistorDef = COMPONENT_CATALOG.find((c) => c.kind === 'resistor')!;

function sample(): PartDefinition {
  return {
    kind: 'demo-res',
    name: 'Demo resistor',
    partNumber: 'DEMO',
    category: 'Passive',
    accuracy: 'ideal',
    geometry: {
      width: 80,
      height: 40,
      pins: [
        { id: 'A', label: 'A', type: 'passive', x: 0, y: 20 },
        { id: 'B', label: 'B', type: 'passive', x: 80, y: 20 },
      ],
    },
    variants: [
      { id: 'axial-1-4w', label: '1/4 W axial', props: { power: 0.25 } },
      { id: 'smd-0805', label: '0805 SMD', props: { power: 0.125 }, bodyMm: { width: 2, height: 1.25 } },
    ],
    defaultVariant: 'axial-1-4w',
    source: { datasheetUrl: 'https://example.com/ds.pdf', dimensionsMm: { width: 6.3, height: 2.5 } },
    views: { realistic: { id: 'axial' }, schematic: { id: 'resistor' } },
  };
}

describe('part schema: accuracy labels', () => {
  it('exposes exactly the four agreed labels', () => {
    expect([...ACCURACY_LABELS]).toEqual(['vendor-model', 'generic-model', 'ideal', 'visual-only']);
  });
  it('rejects a missing or unknown label', () => {
    const bad = { ...sample(), accuracy: 'perfect' as any };
    expect(validatePartDefinition(bad).map((e) => e.code)).toContain('bad-accuracy');
  });
});

describe('part schema: validation', () => {
  it('accepts a well-formed definition', () => {
    expect(validatePartDefinition(sample())).toEqual([]);
  });
  it('flags duplicate pin ids', () => {
    const p = sample();
    p.geometry.pins[1].id = 'A';
    expect(validatePartDefinition(p).map((e) => e.code)).toContain('duplicate-pin');
  });
  it('flags pins far outside the body', () => {
    const p = sample();
    p.geometry.pins[0].x = -500;
    expect(validatePartDefinition(p).map((e) => e.code)).toContain('pin-out-of-bounds');
  });
  it('flags a variant that changes the pin set', () => {
    const p = sample();
    p.variants[1].pins = [{ id: 'A', label: 'A', type: 'passive', x: 0, y: 20 }];
    expect(validatePartDefinition(p).map((e) => e.code)).toContain('variant-pin-mismatch');
  });
  it('flags a default variant that does not exist', () => {
    const p = sample();
    p.defaultVariant = 'nope';
    expect(validatePartDefinition(p).map((e) => e.code)).toContain('bad-default-variant');
  });
  it('flags a real photo without an image-ledger id', () => {
    const p = sample();
    p.views.realistic = { id: 'photo', photo: { file: 'x.jpg' } as any };
    expect(validatePartDefinition(p).map((e) => e.code)).toContain('photo-missing-ledger');
  });
  it('accepts a real photo that has a ledger id', () => {
    const p = sample();
    p.views.realistic = { id: 'photo', photo: { file: 'x.jpg', ledgerId: 'IMG-001' } };
    expect(validatePartDefinition(p)).toEqual([]);
  });
});

describe('part schema: shared pin geometry', () => {
  it('resolves local pin positions from absolute x/y', () => {
    const p = sample();
    expect(resolvePinLocal(p.geometry, p.geometry.pins[1])).toEqual({ x: 80, y: 20 });
  });
  it('rotates pins about the body centre', () => {
    const p = sample();
    const w = resolvePinWorld(p.geometry, p.geometry.pins[1], 100, 100, 90);
    expect(w.x).toBeCloseTo(100 + 40, 6);
    expect(w.y).toBeCloseTo(100 + 20 + 40, 6);
  });
  it('is identical for realistic and schematic resolution', () => {
    const p = sample();
    const real = resolvePartForRender(p, { style: 'realistic' });
    const sch = resolvePartForRender(p, { style: 'schematic' });
    expect(pinGeometrySignature(real.geometry)).toBe(pinGeometrySignature(sch.geometry));
  });
  it('keeps pin positions when a variant only changes props/body', () => {
    const p = sample();
    const a = resolvePartForRender(p, { style: 'realistic', variantId: 'axial-1-4w' });
    const b = resolvePartForRender(p, { style: 'realistic', variantId: 'smd-0805' });
    expect(pinGeometrySignature(a.geometry)).toBe(pinGeometrySignature(b.geometry));
    expect(b.props.power).toBe(0.125);
  });
  it('falls back to the default variant for an unknown variant id', () => {
    const r = resolvePartForRender(sample(), { style: 'realistic', variantId: 'ghost' });
    expect(r.variantId).toBe('axial-1-4w');
  });
});

describe('part schema: adapter over the existing catalog', () => {
  it('converts every catalog part and keeps pins byte-for-byte', () => {
    for (const def of COMPONENT_CATALOG) {
      const part = fromComponentDefinition(def);
      expect(part.geometry.pins.map((p) => p.id)).toEqual(def.pins.map((p) => p.id));
      expect(part.geometry.width).toBe(def.width);
      expect(part.geometry.height).toBe(def.height);
    }
  });
  it('produces no validation errors for any catalog part', () => {
    const errs: string[] = [];
    for (const def of COMPONENT_CATALOG) {
      for (const e of validatePartDefinition(fromComponentDefinition(def))) errs.push(`${def.kind}: ${e.code} ${e.message}`);
    }
    expect(errs).toEqual([]);
  });
  it('matches the canvas pin position for every part, pin and rotation', () => {
    for (const def of COMPONENT_CATALOG) {
      const part = fromComponentDefinition(def);
      for (const rot of [0, 90, 180, 270]) {
        for (const pin of def.pins) {
          const canvas = getPinWorldXY(37, 53, def.width, def.height, pin, rot);
          const schema = resolvePinWorld(part.geometry, part.geometry.pins.find((p) => p.id === pin.id)!, 37, 53, rot);
          expect(schema.x).toBeCloseTo(canvas.x, 9);
          expect(schema.y).toBeCloseTo(canvas.y, 9);
        }
      }
    }
  });
  it('does not claim an accuracy label it was not given', () => {
    expect(fromComponentDefinition(resistorDef).accuracy).toBeUndefined();
    expect(fromComponentDefinition(resistorDef, 'ideal').accuracy).toBe('ideal');
  });
});

describe('part renderer interface', () => {
  const ctx = (style: 'realistic' | 'schematic'): PartRenderContext => {
    const r = resolvePartForRender(sample(), { style });
    return { part: sample(), resolved: r, props: r.props, state: {}, selected: false };
  };
  it('has a renderer registered for both styles', () => {
    expect(getPartRenderer('realistic')).toBeDefined();
    expect(getPartRenderer('schematic')).toBeDefined();
  });
  it('renders both styles and reports the same pin signature', () => {
    const a = renderPart('realistic', ctx('realistic'));
    const b = renderPart('schematic', ctx('schematic'));
    expect(React.isValidElement(a.node)).toBe(true);
    expect(React.isValidElement(b.node)).toBe(true);
    expect(a.pinSignature).toBe(b.pinSignature);
  });
  it('throws if a renderer moves a pin', () => {
    const original = getPartRenderer('schematic')!;
    registerPartRenderer({
      style: 'schematic',
      render: (c) => ({ node: React.createElement('g'), pinSignature: c.resolved.geometry.pins.length + 'moved' }),
    });
    try {
      expect(() => renderPart('schematic', ctx('schematic'))).toThrow(/pin geometry/);
    } finally {
      registerPartRenderer(original);
    }
  });
});
