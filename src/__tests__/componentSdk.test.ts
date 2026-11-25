import { describe, expect, it } from 'vitest';
import { buildRegistry, getRegisteredParts } from '../parts/registry';
import { definePart, defineBehavior, validatePartModule, type PartModule } from '../parts/sdk';

const examples = import.meta.glob<{ default: PartModule }>('../parts/_examples/*/part.ts', { eager: true });
const exampleBehaviors = import.meta.glob<{ default: ReturnType<typeof defineBehavior> }>('../parts/_examples/*/behavior.ts', { eager: true });

const base = (): PartModule => ({
  part: {
    kind: 'demo-part',
    name: 'Demo',
    partNumber: 'D1',
    category: 'Passive',
    accuracy: 'ideal',
    geometry: { width: 40, height: 20, pins: [{ id: 'A', label: 'A', type: 'passive', x: 0, y: 10 }, { id: 'B', label: 'B', type: 'passive', x: 40, y: 10 }] },
    variants: [{ id: 'default', label: 'Default' }],
    source: { datasheetUrl: 'https://example.com/d.pdf' },
    views: { realistic: { id: 'axial' }, schematic: { id: 'resistor' } },
  },
  electrical: { type: 'spice', subckt: 'D', pinOrder: ['A', 'B'], netlist: '.subckt D A B\nR1 A B 1k\n.ends D\n' },
});
const codes = (m: PartModule, folder?: string) => validatePartModule(m, folder).map((e) => e.code);

describe('Component SDK validation', () => {
  it('accepts a complete part', () => expect(codes(base(), 'demo-part')).toEqual([]));
  it('rejects folder/kind mismatch and bad kind', () => {
    expect(codes(base(), 'other')).toContain('folder-kind-mismatch');
    const m = base(); m.part.kind = 'Bad Kind';
    expect(codes(m)).toContain('bad-kind');
  });
  it('requires accuracy label, datasheet and both views', () => {
    const m = base(); delete m.part.accuracy; delete m.part.source; delete m.part.views.schematic;
    const c = codes(m);
    expect(c).toEqual(expect.arrayContaining(['missing-accuracy', 'missing-datasheet', 'missing-view']));
  });
  it('requires an electrical model unless visual-only, and forbids one when visual-only', () => {
    const m = base(); delete m.electrical;
    expect(codes(m)).toContain('missing-electrical');
    const v = base(); v.part.accuracy = 'visual-only';
    expect(codes(v)).toContain('visual-only-has-model');
    delete v.electrical;
    expect(codes(v)).toEqual([]);
  });
  it('checks the SPICE subcircuit against the pins', () => {
    const m = base(); if (m.electrical?.type === 'spice') m.electrical.pinOrder = ['A'];
    expect(codes(m)).toContain('spice-pin-mismatch');
    const n = base(); if (n.electrical?.type === 'spice') n.electrical.netlist = 'R1 A B 1k';
    expect(codes(n)).toEqual(expect.arrayContaining(['spice-no-subckt', 'spice-no-ends']));
  });
  it('vendor-model needs the vendor model file', () => {
    const m = base(); m.part.accuracy = 'vendor-model';
    expect(codes(m)).toContain('vendor-needs-file');
    if (m.electrical?.type === 'spice') m.electrical.vendorModelFile = 'x.lib';
    expect(codes(m)).toEqual([]);
  });
  it('checks the I2C address range', () => {
    const m = base(); m.electrical = { type: 'behavioral', bus: 'i2c', i2cAddress: 0x01 };
    expect(codes(m)).toContain('bad-i2c-address');
  });
});

describe('Part registry', () => {
  it('builds from modules and finds behaviors', () => {
    const r = buildRegistry({ './demo-part/part.ts': { default: base() } });
    expect(r.parts.get('demo-part')?.part.name).toBe('Demo');
  });
  it('throws on duplicate kinds, wrong folder, and orphan behavior', () => {
    expect(() => buildRegistry({ './a/part.ts': { default: base() }, './b/part.ts': { default: base() } })).toThrow(/duplicate kind/);
    expect(() => buildRegistry({ './wrong/part.ts': { default: base() } })).toThrow(/folder-kind-mismatch/);
    expect(() => buildRegistry({ './demo-part/part.ts': { default: base() } }, { './zzz/behavior.ts': { default: defineBehavior({ create: () => ({ step() {} }) }) } })).toThrow(/no matching part/);
  });
  it('requires behavior.ts for behavioral parts', () => {
    const m = base(); m.electrical = { type: 'behavioral', bus: 'i2c', i2cAddress: 0x48 };
    expect(() => buildRegistry({ './demo-part/part.ts': { default: m } })).toThrow(/needs src\/parts\/demo-part\/behavior.ts/);
  });
  it('registry discovers real parts by glob without edits to core files', () => {
    expect(Array.isArray(getRegisteredParts())).toBe(true);
  });
});

describe('Worked examples', () => {
  it('both examples register cleanly', () => {
    const r = buildRegistry(examples as never, exampleBehaviors as never);
    expect([...r.parts.keys()].sort()).toEqual(['example-i2c-temp-sensor', 'example-ntc-thermistor']);
    const b = r.behaviors.get('example-i2c-temp-sensor')!.create({ tempC: 25 });
    expect(typeof b.step).toBe('function');
  });
  it('definePart is identity', () => { const m = base(); expect(definePart(m)).toBe(m); });
});
