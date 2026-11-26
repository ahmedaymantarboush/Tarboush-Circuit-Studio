import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { Proposal } from '../components/AiAgentPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const files = (n: number) => Array.from({ length: n }, (_, i) => ({ type: 'create_file' as const, path: `uno/f${i}.ino`, content: `int v${i} = ${i};\n` }));
function mount(n: number) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<Proposal project={project()} ops={files(n)} deselected={[]} onToggle={() => {}} onApply={vi.fn()} onResolve={vi.fn()} />));
  return {
    host,
    diffs: () => host.querySelectorAll('pre').length,
    hint: () => host.querySelector('[data-testid="none-opened"]')?.textContent ?? null,
    fileButtons: () => [...host.querySelectorAll('button')].filter((b) => /f\d+\.ino/.test(b.textContent ?? '')) as HTMLButtonElement[],
    unmount: () => act(() => root.unmount()),
  };
}

describe('diffs open by default for small proposals', () => {
  it.each([1, 2, 3])('%i file(s): every diff is already open and there is no hint', (n) => {
    const m = mount(n);
    expect(m.diffs()).toBe(n);
    expect(m.hint()).toBeNull();
    expect(m.host.textContent).toContain('int v0 = 0;');
    m.unmount();
  });
  it('4 files: collapsed, and Apply area says 4 files changed, none opened', () => {
    const m = mount(4);
    expect(m.diffs()).toBe(0);
    expect(m.hint()).toBe('4 files changed, none opened');
    expect(m.host.textContent).not.toContain('int v0 = 0;');
    m.unmount();
  });
  it('opening one diff in a big proposal clears the hint; closing it brings it back', async () => {
    const m = mount(5);
    await act(async () => { m.fileButtons()[2].click(); });
    expect(m.diffs()).toBe(1);
    expect(m.host.textContent).toContain('int v2 = 2;');
    expect(m.hint()).toBeNull();
    await act(async () => { m.fileButtons()[2].click(); });
    expect(m.diffs()).toBe(0);
    expect(m.hint()).toBe('5 files changed, none opened');
    m.unmount();
  });
  it('a small proposal can still be collapsed by hand', async () => {
    const m = mount(2);
    await act(async () => { m.fileButtons()[0].click(); });
    expect(m.diffs()).toBe(1);
    m.unmount();
  });
});
