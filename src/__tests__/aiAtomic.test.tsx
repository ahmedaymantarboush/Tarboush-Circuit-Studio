import React, { useState, act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { Proposal } from '../components/AiAgentPanel';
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


(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Proposal card (rendered): Apply is all or nothing', () => {
  function mount(ops: any[], onApply: any, onResolve: any = vi.fn()) {
    const Wrap = () => {
      const [deselected, setDeselected] = useState<number[]>([]);
      return <Proposal project={project()} ops={ops} deselected={deselected} onToggle={(i) => setDeselected((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]))} onApply={onApply} onResolve={onResolve} />;
    };
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host); act(() => root.render(<Wrap />));
    const apply = () => [...host.querySelectorAll('button')].find((b) => /^\s*Apply/.test(b.textContent ?? '')) as HTMLButtonElement;
    const boxes = () => [...host.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    return { host, apply, boxes, unmount: () => act(() => root.unmount()) };
  }
  it('a failing selected change disables Apply, clicking does nothing; unchecking it enables Apply and applies only the good change, complete', async () => {
    const onApply = vi.fn(); const onResolve = vi.fn();
    const m = mount([okOp, badOp], onApply, onResolve);
    expect(m.apply().disabled).toBe(true);
    await act(async () => { m.apply().click(); m.apply().dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onApply).not.toHaveBeenCalled();
    expect(onResolve).not.toHaveBeenCalled();
    await act(async () => { m.boxes()[1].click(); });
    expect(m.apply().disabled).toBe(false);
    await act(async () => { m.apply().click(); });
    expect(onApply).toHaveBeenCalledTimes(1);
    const [next, notice, complete] = onApply.mock.calls[0];
    expect(complete).toBe(true);
    expect(JSON.stringify(next)).toContain('int a;');
    expect(notice).toMatch(/Applied 1 of 2/);
    expect(notice).not.toMatch(/skipped/);
    expect(onResolve).toHaveBeenCalledWith('applied', expect.any(String));
    m.unmount();
  });
  it('re-checking the failing change disables Apply again', async () => {
    const onApply = vi.fn();
    const m = mount([okOp, badOp], onApply);
    await act(async () => { m.boxes()[1].click(); });
    await act(async () => { m.boxes()[1].click(); });
    expect(m.apply().disabled).toBe(true);
    m.unmount();
  });
  it('all good: Apply is enabled and reports complete', async () => {
    const onApply = vi.fn();
    const m = mount([okOp], onApply);
    expect(m.apply().disabled).toBe(false);
    await act(async () => { m.apply().click(); });
    expect(onApply.mock.calls[0][2]).toBe(true);
    m.unmount();
  });
});
