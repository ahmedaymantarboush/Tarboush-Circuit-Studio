import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { applyOperations } from '../services/ai/changes';

const base = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'x\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const thermo = {
  type: 'create_component_definition' as const, kind: 'amp-x', name: 'Amp X', partNumber: 'ampx', category: 'Sensors', packageStyle: 'sensor-module', behavior: 'spi-device',
  pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }, { id: 'CLK', type: 'spi_sck' }, { id: 'CS', type: 'spi_cs' }],
};
const withWire = () => applyOperations(base(), [
  thermo,
  { type: 'add_component', kind: 'amp-x', id: 'a1' },
  { type: 'add_wire', fromNode: 'uno', fromPin: 'D13', toNode: 'a1', toPin: 'CLK' },
]).project;

describe('update_component_definition cannot orphan wires', () => {
  it('refuses to drop a pin that a placed part still has a wire on, naming pin and wire', () => {
    const p = withWire();
    expect(p.wires).toHaveLength(1);
    const r = applyOperations(p, [{ type: 'update_component_definition', kind: 'amp-x', pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }, { id: 'CS', type: 'spi_cs' }] }]).results[0];
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/CLK/);
    expect(r.summary).toMatch(/wire/i);
  });
  it('allows changing pins when the wired ones stay (even reordered or with new ones)', () => {
    const r = applyOperations(withWire(), [{ type: 'update_component_definition', kind: 'amp-x', pins: [{ id: 'CS', type: 'spi_cs' }, { id: 'CLK', type: 'spi_sck' }, { id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }, { id: 'EXTRA' }] }]).results[0];
    expect(r.ok, r.summary).toBe(true);
  });
  it('allows dropping an unwired pin, and updates that do not touch pins', () => {
    const p = withWire();
    expect(applyOperations(p, [{ type: 'update_component_definition', kind: 'amp-x', pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }, { id: 'CLK', type: 'spi_sck' }] }]).results[0].ok).toBe(true);
    expect(applyOperations(p, [{ type: 'update_component_definition', kind: 'amp-x', description: 'd' }]).results[0].ok).toBe(true);
  });
  it('a part that is not placed anywhere can drop any pin', () => {
    const p = applyOperations(base(), [thermo]).project;
    expect(applyOperations(p, [{ type: 'update_component_definition', kind: 'amp-x', pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }] }]).results[0].ok).toBe(true);
  });
});

describe('pin-id warning for behaviours that are not strictly checked', () => {
  const servo = (pins: any[]) => ({ type: 'create_component_definition' as const, kind: 'my-servo', name: 'My Servo', category: 'Motors & Actuators', packageStyle: 'sensor-module', behavior: 'servo', pins });
  it('a servo with made-up pin ids is created but with a warning that lists the usual ids', () => {
    const r = applyOperations(base(), [servo([{ id: 'P1' }, { id: 'P2' }, { id: 'P3' }])]).results[0];
    expect(r.ok, r.summary).toBe(true);
    expect(r.warnings?.join(' ')).toMatch(/servo/i);
    expect(r.warnings?.join(' ')).toMatch(/may not simulate/i);
  });
  it('a servo with the usual pin ids gets no warning', () => {
    // learn the usual ids from the warning, then use them
    const w = applyOperations(base(), [servo([{ id: 'P1' }])]).results[0].warnings!.join(' ');
    const ids = (w.match(/usual pin ids?: ([^)\.]+)/)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    expect(ids.length).toBeGreaterThan(0);
    const r = applyOperations(base(), [servo(ids.map((id) => ({ id })))]).results[0];
    expect(r.ok).toBe(true);
    expect(r.warnings ?? []).toEqual([]);
  });
  it('generic behaviours (spi-device, i2c-device) never warn', () => {
    expect(applyOperations(base(), [thermo]).results[0].warnings ?? []).toEqual([]);
  });
  it('strict behaviours still fail instead of warning', () => {
    const r = applyOperations(base(), [{ type: 'create_component_definition', kind: 'my-led', name: 'L', behavior: 'led', pins: [{ id: 'P' }, { id: 'N' }] }]).results[0];
    expect(r.ok).toBe(false);
  });
});

describe('pin-id warning: edges', () => {
  const servo = (pins: any[]) => ({ type: 'create_component_definition' as const, kind: 'my-servo', name: 'My Servo', category: 'Motors & Actuators', packageStyle: 'sensor-module', behavior: 'servo', pins });
  const usual = () => {
    const w = applyOperations(base(), [servo([{ id: 'P1' }])]).results[0].warnings!.join(' ');
    return (w.match(/usual pin ids?: ([^)\.]+)/)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  };
  it('warns when exactly one usual pin is missing, and names it', () => {
    const ids = usual();
    expect(ids.length).toBeGreaterThan(1);
    const r = applyOperations(base(), [servo(ids.slice(1).map((id) => ({ id })))]).results[0];
    expect(r.ok).toBe(true);
    expect(r.warnings?.join(' ')).toContain(`Missing here: ${ids[0]}.`);
  });
  it('update_component_definition warns when the new pins drop a usual one', () => {
    const ids = usual();
    const p = applyOperations(base(), [servo(ids.map((id) => ({ id })))]).project;
    const ok = applyOperations(p, [{ type: 'update_component_definition', kind: 'my-servo', description: 'd' }]).results[0];
    expect(ok.warnings ?? []).toEqual([]);
    const r = applyOperations(p, [{ type: 'update_component_definition', kind: 'my-servo', pins: ids.slice(1).map((id) => ({ id })) }]).results[0];
    expect(r.ok, r.summary).toBe(true);
    expect(r.warnings?.join(' ')).toContain(`Missing here: ${ids[0]}.`);
  });
});
