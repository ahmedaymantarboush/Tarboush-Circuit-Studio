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

import { contentHash } from '../services/ai/workspace';
describe('computeAiPreview details', () => {
  const edit = { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'append', text: '// x\n' }] } as any;
  it('passes baseHashes: a file the user changed since the AI read it gives no preview', () => {
    const p = proj();
    const stale = { 'uno/main.ino': contentHash('something else entirely') };
    expect(computeAiPreview([{ role: 'assistant', text: 'x', operations: [edit], baseHashes: stale }], p)).toBeNull();
    const fresh = { 'uno/main.ino': contentHash('void setup() {}\n') };
    expect(computeAiPreview([{ role: 'assistant', text: 'x', operations: [edit], baseHashes: fresh }], p)?.map((c) => c.path)).toEqual(['uno/main.ino']);
  });
  it('with two pending proposals the latest one is previewed (not the first)', () => {
    const first = { type: 'create_file', path: 'uno/first.ino', content: '1\n' } as any;
    const second = { type: 'create_file', path: 'uno/second.ino', content: '2\n' } as any;
    const r = computeAiPreview([{ role: 'assistant', text: 'a', operations: [first] }, { role: 'user', text: 'u' }, { role: 'assistant', text: 'b', operations: [second] }], proj());
    expect(r?.map((c) => c.path)).toEqual(['uno/second.ino']);
  });
  it('an older resolved proposal is skipped in favour of the pending one after it', () => {
    const a = { type: 'create_file', path: 'uno/a.ino', content: '1\n' } as any;
    const b = { type: 'create_file', path: 'uno/b.ino', content: '2\n' } as any;
    const r = computeAiPreview([{ role: 'assistant', text: 'a', operations: [a] }, { role: 'assistant', text: 'b', operations: [b], resolution: 'discarded' }], proj());
    expect(r?.map((c) => c.path)).toEqual(['uno/a.ino']);
  });
});
