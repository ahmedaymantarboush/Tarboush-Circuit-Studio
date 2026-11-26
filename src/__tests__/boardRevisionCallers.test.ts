// A board revision can change which pins exist (ESP32-P4: GPIO24 and GPIO25 are on the v1.4 header only). Everything that looks up the
// board's pins must use the board's revision, or a v1.4 board loses those pins in the schematic export, the netlists and the circuit solve.
import { describe, expect, it } from 'vitest';
import { normalizeTcsProject, exportSchematicSvg, exportKicadNetlist } from '../services/exportService';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';

const project = (revision?: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'p4', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-p4', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [], ...(revision ? { revision } : {}) }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: [{ id: 'r', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 300, y: 200 }],
  wires: [
    { id: 'w1', from: { nodeId: 'b', pinId: 'GPIO24' }, to: { nodeId: 'r', pinId: 'A' } },
    { id: 'w2', from: { nodeId: 'r', pinId: 'B' }, to: { nodeId: 'g', pinId: 'GND' } },
  ],
}))).project;

describe('ESP32-P4 v1.4: GPIO24 is a real pin everywhere the board is looked up', () => {
  it('the schematic SVG draws the GPIO24 wire on v1.4 and not on v1.5.2', () => {
    const paths = (rev?: string) => (exportSchematicSvg(project(rev)).match(/<path /g) ?? []).length;
    expect(paths('v1.4')).toBe(2);
    expect(paths('v1.5.2')).toBe(1);
  });
  it('the schematic SVG draws all 40 header pins of the board in v1.4', () => {
    const circles = (exportSchematicSvg(project('v1.4')).match(/r="3.5"/g) ?? []).length;
    expect(circles).toBe(40);
  });
  it('the circuit solve connects GPIO24 on v1.4: an output driven high puts about 3.3 V on the resistor', () => {
    const volts = (rev?: string) => {
      const tel: any = solveCircuitElectricalNetwork(project(rev), { 'b:GPIO24': { mode: 'output', digitalHigh: true, pwmDuty: 0 } }, createSpiceMemory(), 0.02);
      return tel.nodeVoltages['r:A'] as number;
    };
    expect(volts('v1.4')).toBeGreaterThan(3.0);
    expect(volts('v1.4')).toBeLessThan(3.4);
    expect(volts('v1.5.2')).toBeLessThan(0.5);
  });
  it('the KiCad netlist still lists the board and the wire', () => {
    expect(exportKicadNetlist(project('v1.4'))).toContain('GPIO24');
  });
});
