// A project whose boardKind nothing defines used to run as MCU_CATALOG[0] in silence. The loader now refuses the kind by
// name, keeps the board so its wires survive, and the run refuses it again with the same words.
import { describe, expect, it } from 'vitest';
import { normalizeTcsProject } from '../services/exportService';
import { findBoardDefinition, getBoardDefinition, MCU_CATALOG, unresolvedBoardDefinition, unknownBoardKindMessage } from '../catalog/mcuCatalog';
import { exportSchematicSvg } from '../services/exportService';

const project = (boardKind: string, extra: Record<string, unknown> = {}) => ({
  format: 'tarboush-project',
  version: 1,
  exportedAt: '',
  name: 'Blink',
  activeBoardId: 'b',
  boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [] },
  components: [],
  wires: [],
  ...extra,
});

describe('an unknown board kind is refused by name at load', () => {
  it('names the project and the kind, keeps the board, and marks it unresolved', () => {
    const r = normalizeTcsProject(project('esp32-s3-devkitc-1'));
    const b = r.project.boards[0];
    expect(b.boardKind).toBe('esp32-s3-devkitc-1');
    expect(b.unresolvedBoardKind).toBe('esp32-s3-devkitc-1');
    const note = r.diagnostics.filter((d) => d.includes('esp32-s3-devkitc-1'));
    expect(note).toHaveLength(1);
    expect(note[0]).toContain('Project "Blink"');
    expect(note[0]).toContain('is not a catalog kind');
    expect(note[0]).toBe(`Project "Blink", board "b": ${unknownBoardKindMessage('esp32-s3-devkitc-1')}`);
  });
  it('keeps the wires that were drawn on it, so the layout survives the fix', () => {
    const r = normalizeTcsProject(project('not-a-board', {
      components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'D13' }, to: { nodeId: 'r', pinId: 'A' } }],
    }));
    expect(r.project.wires).toHaveLength(1);
    expect((r.project.wires[0] as any).from.pinId).toBe('D13');
    // and no wire is judged against the fallback board's pin table
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(0);
  });
  it('says nothing about a catalog kind, a custom board kind, or the esp32 alias', () => {
    for (const kind of ['arduino-uno', 'esp32', 'esp8266-nodemcu']) {
      const r = normalizeTcsProject(project(kind));
      expect(r.project.boards[0].unresolvedBoardKind).toBeUndefined();
      expect(r.diagnostics.filter((d) => d.includes('is not a catalog kind'))).toHaveLength(0);
    }
    const custom = normalizeTcsProject(project('custom-tiva', {
      customBoards: [{ kind: 'custom-tiva', name: 'Mine', family: 'tiva', familyLabel: 'Tiva', cpu: 'TM4C123', shortName: 'Mine', pins: [{ id: 'PB6', label: 'PB6', gpioNumber: 1 }], supportedLanguages: ['arduino'], flashKb: 256, ramKb: 32, builtInLedGpio: 1 }],
    }));
    expect(custom.project.boards[0].unresolvedBoardKind).toBeUndefined();
    expect(custom.diagnostics.filter((d) => d.includes('is not a catalog kind'))).toHaveLength(0);
  });
  it('nothing draws an unresolved kind as another board: the placeholder is not the Uno, and an export carries no Uno pin', () => {
    const uno = getBoardDefinition('arduino-uno');
    const ph = getBoardDefinition('no-such-board');
    expect(ph.unresolved).toBe(true);
    expect(ph.kind).toBe('no-such-board');
    expect(ph.pins).toHaveLength(0);
    expect(ph.width).not.toBe(uno.width);
    expect(ph.height).not.toBe(uno.height);
    expect(ph.cpu).not.toBe(uno.cpu);
    expect(ph).toEqual(unresolvedBoardDefinition('no-such-board'));
    // and it stays that way through a real export: no Uno header pin appears in the SVG
    const svg = exportSchematicSvg(normalizeTcsProject(project('no-such-board')).project, [ph], []);
    for (const pin of ['AREF', 'D13', 'RESET']) expect(svg).not.toContain(`>${pin}<`);
    expect(svg).toContain('no-such-board');
  });
  it('findBoardDefinition answers undefined where getBoardDefinition draws a placeholder, and MCU_CATALOG[0] is the Uno R3', () => {
    expect(findBoardDefinition('esp32-s3-devkitc-1')).toBeUndefined();
    expect(getBoardDefinition('esp32-s3-devkitc-1').kind).toBe('esp32-s3-devkitc-1');
    expect(getBoardDefinition('esp32-s3-devkitc-1').unresolved).toBe(true);
    expect(MCU_CATALOG[0].kind).toBe('arduino-uno');
    expect(findBoardDefinition('esp32')?.kind).toBe('esp32-devkit-v1');
  });
});
