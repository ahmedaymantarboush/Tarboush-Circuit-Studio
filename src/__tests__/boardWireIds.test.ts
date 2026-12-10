// When a board's pin set changes between versions (the micro:bit and the ESP32-P4 board were corrected to their real headers), saved
// wires can sit on pin ids the board no longer has. Loading keeps those wires and says so: one note per wire end, in English and Arabic.
import { describe, expect, it } from 'vitest';
import { normalizeTcsProject } from '../services/exportService';

const raw = (wires: any[], boards: any[] = [{ id: 'b', boardKind: 'microbit-v2' }], customBoards?: any[]) => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'mb', activeBoardId: boards[0].id,
  boards: boards.map((b) => ({ x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [], ...b })),
  fileGroups: { g: [{ name: 'main.py', content: '' }] },
  components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
  wires, ...(customBoards ? { customBoards } : {}),
});
const w = (id: string, pinId: string, nodeId = 'b') => ({ id, from: { nodeId, pinId }, to: { nodeId: 'l1', pinId: 'A' } });
const load = (...a: Parameters<typeof raw>) => normalizeTcsProject(JSON.parse(JSON.stringify(raw(...a))));
const notes = (r: { diagnostics: string[] }) => r.diagnostics.filter((d) => d.includes('does not have'));

describe('wires on pin ids the board does not have', () => {
  it('micro:bit: a wire on the old Nano pin D2 is kept and listed with wire, pin and board, in English and Arabic', () => {
    const r = load([w('w1', 'D2'), w('w2', 'A0')]);
    expect(r.project.wires).toHaveLength(2);
    expect(notes(r)).toHaveLength(2);
    const n = notes(r)[0];
    for (const s of ['w1', 'D2', 'micro:bit', 'P0']) expect(n).toContain(s);
    expect(n).toContain('السلك "w1"');
    expect(n).toContain('أعد توصيله');
    expect(notes(r)[1]).toContain('A0');
  });
  it('the same for the micro:bit V1, and for a custom board with its own pin list', () => {
    expect(notes(load([w('w1', 'D2')], [{ id: 'b', boardKind: 'microbit-v1' }]))).toHaveLength(1);
    const custom = [{ kind: 'my-board', name: 'My board', shortName: 'mine', pins: [{ id: 'X1', label: 'X1', side: 'left', offset: 10, type: 'gpio' }] }];
    expect(notes(load([w('w1', 'X1'), w('w2', 'X2')], [{ id: 'b', boardKind: 'my-board' }], custom))).toHaveLength(1);
  });
  it('wires on pins that exist give no note', () => {
    expect(notes(load([w('w1', 'P0'), w('w2', '3V'), w('w3', 'GND')]))).toEqual([]);
  });
  it('a wire end on a component pin or on another node is never judged', () => {
    const wire = { id: 'w9', from: { nodeId: 'l1', pinId: 'K' }, to: { nodeId: 'ghost', pinId: 'Z9' } };
    expect(notes(load([wire]))).toEqual([]);
  });
  it('each wire end is checked: a wire whose both ends are on boards gets a note per bad end', () => {
    const boards = [{ id: 'b', boardKind: 'microbit-v2' }, { id: 'c', boardKind: 'microbit-v2' }];
    const wire = { id: 'w5', from: { nodeId: 'b', pinId: 'D2' }, to: { nodeId: 'c', pinId: 'D3' } };
    expect(notes(load([wire], boards))).toHaveLength(2);
  });
  it('a board whose kind is unknown is skipped by the wire check, and refused by name by the loader', () => {
    const r = load([w('w1', 'ZZ9')], [{ id: 'b', boardKind: 'no-such-board' }]);
    // no pin table of its own, so no wire is judged against the fallback board's pins
    expect(notes(r)).toEqual([]);
    // and the kind is refused once, naming the project and the kind, rather than becoming the fallback board in silence
    const refusal = r.diagnostics.filter((d) => d.includes('is not a catalog kind'));
    expect(refusal).toHaveLength(1);
    expect(refusal[0]).toContain('"no-such-board"');
    expect(refusal[0]).toContain('Project "mb"');
    expect(r.project.boards[0].unresolvedBoardKind).toBe('no-such-board');
  });
});

describe('the check uses the board revision', () => {
  it('GPIO24 is on the ESP32-P4 header in v1.4 only', () => {
    const wire = w('w1', 'GPIO24');
    expect(notes(load([wire], [{ id: 'b', boardKind: 'esp32-p4', revision: 'v1.4' }]))).toHaveLength(0);
    expect(notes(load([wire], [{ id: 'b', boardKind: 'esp32-p4' }]))).toHaveLength(1);
    expect(notes(load([wire], [{ id: 'b', boardKind: 'esp32-p4', revision: 'v1.5.2' }]))).toHaveLength(1);
  });
  it('an old micro:bit-style id on the P4 board (S3 header ids like GPIO12 do not exist there) is noted', () => {
    expect(notes(load([w('w1', 'GPIO12')], [{ id: 'b', boardKind: 'esp32-p4' }]))).toHaveLength(1);
  });
});
