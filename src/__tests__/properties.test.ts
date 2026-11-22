import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { COMPONENT_CATALOG, getComponentDefinition } from '../catalog/componentCatalog';
import { getPropertyFields } from '../catalog/propertySchemas';
import { PropertiesModal } from '../components/PropertiesModal';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import type { TcsProject } from '../types/circuit';

describe('component properties', () => {
  it('exposes LED color, Vf and max current; fields have valid ranges', () => {
    const led = getComponentDefinition('led-red', []);
    const keys = getPropertyFields(led).map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['color', 'forwardVoltage', 'maxCurrentMa']));
    for (const def of COMPONENT_CATALOG) {
      for (const f of getPropertyFields(def)) {
        if (f.kind === 'slider' || f.kind === 'number') expect(f.max! > f.min!, `${def.kind}.${f.key}`).toBe(true);
        if (f.kind === 'select') expect(f.options?.length, `${def.kind}.${f.key}`).toBeGreaterThan(0);
      }
    }
  });

  it('renders the dialog for a placed LED', () => {
    const def = getComponentDefinition('led-red', []);
    const html = renderToStaticMarkup(
      createElement(PropertiesModal, {
        comp: { id: 'led1', kind: 'led-red', x: 0, y: 0 },
        def,
        telemetry: { nodeVoltages: {}, pinStates: {}, componentStates: { led1: { currentMa: 12 } }, faults: [], totalCurrentMa: 0, totalPowerMw: 0 },
        onUpdateProp: () => {}, onUpdateComp: () => {}, onEditDefinition: () => {}, onOpenDatasheet: () => {}, onClose: () => {},
      })
    );
    expect(html).toContain('Forward voltage');
    expect(html).toContain('Max current');
    expect(html).toContain('currentMa');
  });

  it('maxCurrentMa changes when the overcurrent warning fires', () => {
    const mk = (maxCurrentMa: number): TcsProject => ({
      format: 'tarboush-project', version: 1, exportedAt: '', name: 't', boards: [], fileGroups: {}, activeBoardId: '',
      components: [
        { id: 'v', kind: 'power-5v', x: 0, y: 0 },
        { id: 'g', kind: 'power-gnd', x: 0, y: 0 },
        { id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 100 } },
        { id: 'l', kind: 'led-red', x: 0, y: 0, props: { maxCurrentMa } },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'v', pinId: 'OUT' }, to: { nodeId: 'r', pinId: 'A' } },
        { id: 'w2', from: { nodeId: 'r', pinId: 'B' }, to: { nodeId: 'l', pinId: 'A' } },
        { id: 'w3', from: { nodeId: 'l', pinId: 'K' }, to: { nodeId: 'g', pinId: 'GND' } },
      ],
    } as TcsProject);
    const run = (m: number) => solveCircuitElectricalNetwork(mk(m), {}, createSpiceMemory(), 0.016, [], []);
    expect(run(40).faults.some((f) => f.id.startsWith('led-overcurrent'))).toBe(false);
    expect(run(5).faults.some((f) => f.id.startsWith('led-overcurrent'))).toBe(true);
  });
});
