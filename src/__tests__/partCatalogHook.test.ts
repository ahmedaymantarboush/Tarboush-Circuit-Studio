import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { getRegisteredParts } from '../parts/registry';
import { buildRegistry } from '../parts/registry';
import { partModuleToComponentDefinition } from '../parts/catalogAdapter';
import type { PartModule } from '../parts/sdk';

const examples = import.meta.glob<{ default: PartModule }>('../parts/_examples/*/part.ts', { eager: true });
const exampleBehaviors = import.meta.glob<{ default: never }>('../parts/_examples/*/behavior.ts', { eager: true });

describe('registry to editor catalog hook', () => {
  it('every registered part appears in the component picker catalog exactly once', () => {
    for (const m of getRegisteredParts()) {
      expect(COMPONENT_CATALOG.filter((c) => c.kind === m.part.kind)).toHaveLength(1);
    }
  });
  it('adapter keeps pins exactly and never claims behavior the solver does not run', () => {
    const r = buildRegistry(examples as never, exampleBehaviors as never);
    for (const m of r.parts.values()) {
      const d = partModuleToComponentDefinition(m);
      expect(d.kind).toBe(m.part.kind);
      expect(d.width).toBe(m.part.geometry.width);
      expect(d.height).toBe(m.part.geometry.height);
      expect(d.pins.map((p) => [p.id, p.x, p.y])).toEqual(m.part.geometry.pins.map((p) => [p.id, p.x, p.y]));
      expect(d.behavior).toBe('none');
      expect(d.description).toMatch(/SDK part/);
      expect(d.description).toContain(m.part.accuracy!);
      expect(d.datasheetUrl).toBe(m.part.source!.datasheetUrl);
    }
  });
  it('falls back to the Custom category for an unknown category', () => {
    const r = buildRegistry(examples as never, exampleBehaviors as never);
    const m = structuredClone(r.parts.get('example-ntc-thermistor')!);
    m.part.category = 'Nonsense';
    expect(partModuleToComponentDefinition(m).category).toBe('Custom');
  });
});
