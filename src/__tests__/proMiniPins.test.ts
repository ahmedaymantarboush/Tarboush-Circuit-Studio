import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';

// SparkFun Arduino Pro Mini 328 datasheet PDF (https://cdn.sparkfun.com/assets/d/5/2/f/0/ProMini16MHzv2.pdf), opened 2026-11-26:
// left edge TX0 RXI RST GND 2..9, right edge RAW GND RST VCC A3 A2 A1 A0 13 12 11 10, A4/A5/A6/A7 on the inner pads, "User (D13): Green" LED,
// "Raw: 5V-16V", "VCC: 5V". The board has no USB, no 3V3 pin, no AREF pad and no 5V pin. The 3.3V/8MHz sheet (DEV-11114, https://cdn.sparkfun.com/assets/c/6/2/2/1/ProMini8MHzv2.pdf, opened 2026-11-27) has the identical pin table, Raw 3.3V-16V, VCC 3.3V.
const kinds = ['arduino-pro-mini-5v', 'arduino-pro-mini-3v3'];
const def = (k: string) => MCU_CATALOG.find((b) => b.kind === k)!;
const col = (k: string, side: 'left' | 'right') => def(k).pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);

describe.each(kinds)('%s header', (k) => {
  it('left edge is TX0, RX1, RST, GND, D2..D9', () => {
    expect(col(k, 'left')).toEqual(['D1', 'D0', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9']);
  });
  it('right edge is RAW, GND, RST, VCC, A3..A0, D13..D10, then the inner pads A4..A7', () => {
    expect(col(k, 'right')).toEqual(['RAW', 'GND2', 'RST2', 'VCC', 'A3', 'A2', 'A1', 'A0', 'D13', 'D12', 'D11', 'D10', 'A4', 'A5', 'A6', 'A7']);
  });
  it('has no 3V3, 5V, VIN or AREF pin (the real board has none)', () => {
    const ids = def(k).pins.map((p) => p.id);
    for (const bad of ['3V3', '5V', 'VIN', 'AREF']) expect(ids).not.toContain(bad);
  });
  it('is not a USB board and its LED is D13', () => {
    expect(def(k).hasUsb).toBeFalsy();
    expect(def(k).builtInLedGpio).toBe(13);
  });
  it('A6 and A7 are analog-input only', () => {
    for (const id of ['A6', 'A7']) expect(def(k).pins.find((p) => p.id === id)!.inputOnly).toBe(true);
  });
});

describe('Pro Mini supply pin through the solver', () => {
  const vcc = (kind: string) => {
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'pm', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'VCC' }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
    return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages['b:VCC'];
  };
  it('VCC is 5 V on the 5 V board and 3.3 V on the 3.3 V board', () => {
    expect(vcc('arduino-pro-mini-5v')).toBeCloseTo(5, 1);
    expect(vcc('arduino-pro-mini-3v3')).toBeCloseTo(3.3, 1);
  });
  it('RAW is an input the regulator is not simulated for: it is passive and drives nothing', () => {
    for (const k of kinds) expect(def(k).pins.find((p) => p.id === 'RAW')!.type).toBe('passive');
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'pm', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'arduino-pro-mini-5v', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'RAW' }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
    expect(solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages['b:RAW'] ?? 0).toBeCloseTo(0, 1);
  });
});

describe('saved projects wired to the pins the Pro Mini never had', () => {
  const load = (kind: string, pins: string[]) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: pins.map((p, i) => ({ id: `w${i}`, from: { nodeId: 'b', pinId: p }, to: { nodeId: 'l1', pinId: 'A' } })),
  })));
  const notes = (r: { diagnostics: string[] }) => r.diagnostics.filter((d) => d.includes('does not have'));
  it.each(kinds)('%s: wires on 5V, 3V3, VIN and AREF load, are kept, and each is named in English and Arabic', (k) => {
    const r = load(k, ['5V', '3V3', 'VIN', 'AREF']);
    expect(r.project.wires).toHaveLength(4);
    const n = notes(r);
    expect(n).toHaveLength(4);
    ['5V', '3V3', 'VIN', 'AREF'].forEach((p, i) => { expect(n[i]).toContain(`"w${i}"`); expect(n[i]).toContain(p); expect(n[i]).toContain('السلك'); });
    expect(n[0]).toContain('VCC');
  });
  it.each(kinds)('%s: wires on pins it still has give no note', (k) => {
    expect(notes(load(k, ['D13', 'A0', 'A7', 'GND', 'RST', 'D0']))).toEqual([]);
  });
  it('the 3.3V board says where its pinout comes from', () => {
    expect(String((def('arduino-pro-mini-3v3').specs as Record<string, string>)['Pinout source'])).toMatch(/DEV-11114.*identical to the 5V\/16MHz sheet/);
  });
});
