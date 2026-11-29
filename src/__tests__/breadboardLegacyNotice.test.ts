// Saved projects made while the half breadboard joined its top and bottom rails: loading says the rails are now independent. Nothing is added or changed in the project.
import { describe, expect, it } from 'vitest';
import { normalizeTcsProject } from '../services/exportService';
import { wire } from './golden/harness';

const proj = (wires: any[], extra: any[] = []) => ({
  format: 'tarboush-project', version: 1, name: 'bb', boards: [], fileGroups: {}, activeBoardId: '',
  components: [{ id: 'b', kind: 'breadboard-half', x: 0, y: 0 }, { id: 'r', kind: 'resistor', x: 0, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 0 }, { id: 'g', kind: 'power-gnd', x: 0, y: 0 }, ...extra],
  wires,
});
const notes = (p: any) => normalizeTcsProject(p).diagnostics.filter((d) => /independent rails/i.test(d));

describe('legacy half-breadboard rail notice', () => {
  const legacy = () => proj([wire('1', ['v', 'OUT'], ['b', 'TOP_PLUS']), wire('2', ['b', 'BOT_PLUS'], ['r', 'A'])]);
  it('wires on TOP_PLUS and BOT_PLUS that nothing else joins: one notice naming the board and the rails, and saying a jumper is needed', () => {
    const n = notes(legacy());
    expect(n).toHaveLength(1);
    expect(n[0]).toContain('"b"');
    expect(n[0]).toMatch(/TOP_PLUS/);
    expect(n[0]).toMatch(/BOT_PLUS/);
    expect(n[0]).toMatch(/jumper/i);
  });
  it('the minus rails are reported too, in the same single notice', () => {
    const n = notes(proj([wire('1', ['g', 'GND'], ['b', 'TOP_MINUS']), wire('2', ['b', 'BOT_MINUS'], ['r', 'B'])]));
    expect(n).toHaveLength(1);
    expect(n[0]).toMatch(/TOP_MINUS/);
  });
  it('both pairs affected: one notice per board naming both', () => {
    const n = notes(proj([wire('1', ['v', 'OUT'], ['b', 'TOP_PLUS']), wire('2', ['b', 'BOT_PLUS'], ['r', 'A']), wire('3', ['g', 'GND'], ['b', 'TOP_MINUS']), wire('4', ['b', 'BOT_MINUS'], ['r', 'B'])]));
    expect(n).toHaveLength(1);
    expect(n[0]).toMatch(/TOP_PLUS.*BOT_PLUS/);
    expect(n[0]).toMatch(/TOP_MINUS.*BOT_MINUS/);
  });
  it('no notice: a new project that already has the jumper, only one end of a rail wired, or no breadboard', () => {
    expect(notes(proj([wire('1', ['v', 'OUT'], ['b', 'TOP_PLUS']), wire('j', ['b', 'TOP_PLUS'], ['b', 'BOT_PLUS']), wire('2', ['b', 'BOT_PLUS'], ['r', 'A'])]))).toHaveLength(0);
    expect(notes(proj([wire('1', ['v', 'OUT'], ['b', 'TOP_PLUS']), wire('2', ['b', 'ROW_1'], ['r', 'A'])]))).toHaveLength(0);
    expect(notes({ ...proj([]), components: [] })).toHaveLength(0);
  });
  it('no notice when the two rails are joined through other parts of the wiring (a wire chain)', () => {
    expect(notes(proj([wire('1', ['v', 'OUT'], ['b', 'TOP_PLUS']), wire('2', ['v', 'OUT'], ['b', 'BOT_PLUS'])]))).toHaveLength(0);
  });
  it('the project is not mutated: wires, components and the input object are unchanged', () => {
    const p = legacy();
    const before = JSON.stringify(p);
    const out = normalizeTcsProject(p).project;
    expect(JSON.stringify(p)).toBe(before);
    expect(out.wires).toHaveLength(2);
    expect(out.components).toHaveLength(4);
  });
  it('the mini breadboard (no rails) never gets the notice', () => {
    expect(notes(proj([wire('1', ['v', 'OUT'], ['m', 'COL_1'])], [{ id: 'm', kind: 'breadboard-mini', x: 0, y: 0 }]))).toHaveLength(0);
  });
});
