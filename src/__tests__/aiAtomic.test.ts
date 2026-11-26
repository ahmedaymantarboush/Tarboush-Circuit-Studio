import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { applyOperations } from '../services/ai/changes';

const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\n' }] },
  components: [], wires: [], activeBoardId: 'uno',
});
const okOp = { type: 'create_file' as const, path: 'uno/a.ino', content: 'int a;\n' };
const badOp = { type: 'edit_file' as const, path: 'uno/main.ino', edits: [{ kind: 'replace' as const, find: 'NOPE', text: 'x' }] };

describe('applyOperations atomic mode', () => {
  it('default stays best-effort: the good op applies, the bad one is reported', () => {
    const r = applyOperations(project(), [okOp, badOp]);
    expect(r.results.map((x) => x.ok)).toEqual([true, false]);
    expect(JSON.stringify(r.project)).toContain('int a;');
    expect(r.applied).toBe(false);
  });
  it('atomic: one failure means nothing changes and the project is returned as it was', () => {
    const p = project();
    const r = applyOperations(p, [okOp, badOp], { atomic: true });
    expect(r.applied).toBe(false);
    expect(r.project).toEqual(p);
    expect(JSON.stringify(r.project)).not.toContain('int a;');
    expect(r.results.map((x) => x.ok)).toEqual([true, false]); // still reported so the user sees what failed
  });
  it('atomic: all good means everything applies', () => {
    const r = applyOperations(project(), [okOp], { atomic: true });
    expect(r.applied).toBe(true);
    expect(JSON.stringify(r.project)).toContain('int a;');
  });
  it('atomic with no operations is a no-op, not an error', () => {
    const p = project();
    const r = applyOperations(p, [], { atomic: true });
    expect(r.applied).toBe(true);
    expect(r.project).toEqual(p);
  });
  it('the input project is never mutated', () => {
    const p = project(); const before = JSON.stringify(p);
    applyOperations(p, [okOp, badOp], { atomic: true });
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('the panel only applies when every selected change works', () => {
  it('static check: Apply is disabled while any selected change fails', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/components/AiAgentPanel.tsx', 'utf8');
    expect(src).toMatch(/disabled=\{okCount === 0 \|\| failedCount > 0\}/);
  });
});
