// exportSchematicSvg: a component pin with an absolute x/y (perfboard pads) is drawn at component x + pin.x, y + pin.y.
// perfboard-12x7 pad R2C1 sits at x 18 (margin) and y 38 (margin 18 plus one 20 pitch row). Before this the branch had no test.
import { describe, expect, it } from 'vitest';
import { circuit, wire } from './golden/harness';
import { exportSchematicSvg } from '../services/exportService';
import { getComponentDefinition } from '../catalog/componentCatalog';

describe('SVG export, component pins with absolute positions', () => {
  const def = getComponentDefinition('perfboard-12x7');
  const proj = circuit([{ id: 'p', kind: 'perfboard-12x7' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }],
    [wire('1', ['p', 'R2C1'], ['r', 'A'])]) as any;
  proj.components[0].x = 200; proj.components[0].y = 100; // the harness places every part at 0, 0
  proj.components[1].x = 500; proj.components[1].y = 300;
  const svg = exportSchematicSvg(proj);
  it('the catalog places R2C1 at 18, 38', () => {
    const p = def.pins.find((q) => q.id === 'R2C1')!;
    expect([p.x, p.y]).toEqual([18, 38]);
  });
  it('R2C1 is drawn at component x + 18, y + 38', () => {
    expect(svg).toContain('<circle cx="218" cy="138" r="3" fill="#22c55e"/>');
  });
  it('the wire starts at that pad', () => {
    expect(svg).toMatch(/<path d="M 218 138 C /);
  });
  it('the first row is not drawn on the top edge: R1C1 is at 218, 118', () => {
    expect(svg).toContain('<circle cx="218" cy="118" r="3" fill="#22c55e"/>');
  });
});
