import { describe, expect, it } from 'vitest';
import type { ComponentDefinition, TcsProject } from '../types/circuit';
import { createPartsMemory, partsForStep, recordPartsStep } from '../services/ai/partsUndo';
import { applyOperations } from '../services/ai/changes';

const base = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'x\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const part = { type: 'create_component_definition' as const, kind: 'amp-x', name: 'Amp X', partNumber: 'a', category: 'Sensors', packageStyle: 'sensor-module', behavior: 'spi-device', description: 'v1', pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }] };

// Project and custom parts are separate state and the undo list holds only projects, as in App.tsx. The parts logic
// (recordPartsStep, partsForStep) is the very code App.tsx calls; only the plain list handling around it is rebuilt here.
function app(initial: TcsProject, parts: ComponentDefinition[]) {
  const mem = createPartsMemory();
  const s = { project: initial, parts, past: [] as TcsProject[], future: [] as TcsProject[] };
  return {
    s,
    applyAi(next: TcsProject) {
      const { customComponents: np, ...rest } = next;
      if (np) { recordPartsStep(mem, { project: s.project, parts: s.parts }, { project: rest as TcsProject, parts: np }); s.parts = np; }
      s.past.push(s.project); s.future = []; s.project = rest as TcsProject;
    },
    undo() {
      const prev = s.past.pop(); if (!prev) return;
      s.future.unshift(s.project);
      const cur = s.project; s.project = prev;
      const pp = partsForStep(mem, { project: cur, parts: s.parts }, prev); if (pp) s.parts = pp;
    },
    redo() {
      const nx = s.future.shift(); if (!nx) return;
      s.past.push(s.project);
      const cur = s.project; s.project = nx;
      const np = partsForStep(mem, { project: cur, parts: s.parts }, nx); if (np) s.parts = np;
    },
  };
}
const withParts = (p: TcsProject, parts: ComponentDefinition[]) => ({ ...p, customComponents: parts });

describe('undo restores custom parts together with the project', () => {
  it('create a part and place it: undo removes both, redo brings both back', () => {
    const a = app(base(), []);
    const r = applyOperations(withParts(a.s.project, a.s.parts), [part, { type: 'add_component', kind: 'amp-x', id: 'a1' }], { atomic: true });
    expect(r.applied).toBe(true);
    a.applyAi(r.project);
    expect(a.s.parts.map((p) => p.kind)).toEqual(['amp-x']);
    expect(a.s.project.components).toHaveLength(1);
    a.undo();
    expect(a.s.parts).toEqual([]);
    expect(a.s.project.components).toHaveLength(0);
    a.redo();
    expect(a.s.parts.map((p) => p.kind)).toEqual(['amp-x']);
    expect(a.s.project.components).toHaveLength(1);
  });
  it('update a part: undo brings back the OLD definition, redo the new one', () => {
    const a = app(base(), []);
    a.applyAi(applyOperations(withParts(a.s.project, a.s.parts), [part], { atomic: true }).project);
    a.applyAi(applyOperations(withParts(a.s.project, a.s.parts), [{ type: 'update_component_definition', kind: 'amp-x', description: 'v2' }], { atomic: true }).project);
    expect(a.s.parts[0].description).toBe('v2');
    a.undo();
    expect(a.s.parts[0].description).toBe('v1');
    a.undo();
    expect(a.s.parts).toEqual([]);
    a.redo(); a.redo();
    expect(a.s.parts[0].description).toBe('v2');
  });
  it('steps that did not touch parts leave the parts alone', () => {
    const a = app(base(), []);
    a.applyAi(applyOperations(withParts(a.s.project, a.s.parts), [part], { atomic: true }).project);
    a.s.past.push(a.s.project); a.s.project = { ...a.s.project, name: 'renamed' }; // a normal edit
    a.undo();
    expect(a.s.parts.map((p) => p.kind)).toEqual(['amp-x']);
  });
});

describe('PartsMemory', () => {
  it('is keyed by the project object, and unknown projects recall nothing', () => {
    const m = createPartsMemory(); const p = base();
    expect(m.recall(p)).toBeUndefined();
    m.remember(p, []);
    expect(m.recall(p)).toEqual([]);
    expect(m.recall({ ...p })).toBeUndefined();
  });
});

describe('partsForStep', () => {
  const parts = (k: string) => [{ kind: k }] as unknown as ComponentDefinition[];
  it('an unrecorded target returns undefined, so the caller leaves the parts alone, and nothing is remembered', () => {
    const m = createPartsMemory(); const cur = base(); const target = base();
    expect(partsForStep(m, { project: cur, parts: parts('a') }, target)).toBeUndefined();
    expect(m.recall(cur)).toBeUndefined(); // the "leaving" parts are only remembered when we are restoring some
  });
  it('a recorded target returns its parts and remembers the ones being left (so the reverse step works)', () => {
    const m = createPartsMemory(); const cur = base(); const target = base();
    m.remember(target, parts('old'));
    expect(partsForStep(m, { project: cur, parts: parts('new') }, target)).toEqual(parts('old'));
    expect(m.recall(cur)).toEqual(parts('new'));
  });
  it('a recorded EMPTY parts list is restored as empty, not mistaken for "nothing recorded"', () => {
    const m = createPartsMemory(); const target = base();
    m.remember(target, []);
    expect(partsForStep(m, { project: base(), parts: parts('x') }, target)).toEqual([]);
  });
});
