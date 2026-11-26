import { describe, expect, it, vi } from 'vitest';
import { applyIfComplete, REFUSED_NOTICE } from '../services/ai/applyGuard';

describe('applyIfComplete', () => {
  it('applies only when complete is exactly true', () => {
    const apply = vi.fn(); const refuse = vi.fn();
    expect(applyIfComplete(true, apply, refuse)).toBe(true);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(refuse).not.toHaveBeenCalled();
  });
  it.each([false, undefined, null, 'true', 1, {}])('refuses %p and never applies', (v) => {
    const apply = vi.fn(); const refuse = vi.fn();
    expect(applyIfComplete(v, apply, refuse)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(refuse).toHaveBeenCalledWith(REFUSED_NOTICE);
  });
  it('App.tsx routes applyAiProject and the preview through these functions (guard default is refuse)', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/App.tsx', 'utf8');
    expect(src).toContain("applyIfComplete(complete, () => applyAiProjectNow(applied, notice), showToast)");
    expect(src).toMatch(/applyAiProject = \(applied: TcsProject, notice: string, complete = false\)/);
  });
});

import { computeAiPreview } from '../services/ai/applyGuard';
const proj = (): any => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const good = { type: 'create_file', path: 'uno/a.ino', content: 'int a;\n' } as any;
const bad = { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'NOPE', text: 'x' }] } as any;

describe('editor preview (computeAiPreview)', () => {
  it('shows the changes of a fully working selection', () => {
    const r = computeAiPreview([{ role: 'assistant', text: 'x', operations: [good] }], proj());
    expect(r?.map((c) => c.path)).toEqual(['uno/a.ino']);
  });
  it('shows NOTHING when one selected change fails (atomic), even though another would work', () => {
    expect(computeAiPreview([{ role: 'assistant', text: 'x', operations: [good, bad] }], proj())).toBeNull();
  });
  it('unchecking the failing change brings the preview back', () => {
    const r = computeAiPreview([{ role: 'assistant', text: 'x', operations: [good, bad], deselected: [1] }], proj());
    expect(r?.map((c) => c.path)).toEqual(['uno/a.ino']);
  });
  it('resolved or empty proposals give no preview', () => {
    expect(computeAiPreview([{ role: 'assistant', text: 'x', operations: [good], resolution: 'applied' }], proj())).toBeNull();
    expect(computeAiPreview([], proj())).toBeNull();
  });
});
