import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { EditorMenuBar } from '../components/EditorMenuBar';
import { SpeedControl } from '../components/SpeedControl';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
function mount(el: React.ReactElement) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host); act(() => root.render(el)); return host;
}
const noop = () => {};
function bar(isMobile: boolean, extra: Record<string, unknown> = {}) {
  const props: any = new Proxy({ projectName: 'p', isMobile, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false, simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, showElectricalOverlay: true, snapToGrid: true, canUndo: false, canRedo: false, ...extra }, { get: (t: any, k: string) => (k in t ? t[k] : noop) });
  return mount(<EditorMenuBar {...props} />);
}
describe('mobile speed select', () => {
  it('the phone toolbar has the speed select and it changes the speed', () => {
    const onChangeSpeed = vi.fn();
    const h = bar(true, { onChangeSpeed });
    const sel = h.querySelector('select[aria-label="Speed preset"]') as HTMLSelectElement;
    expect(sel).not.toBeNull();
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, '2');
    act(() => { sel.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(onChangeSpeed).toHaveBeenCalledWith(2);
  });
  it('the phone toolbar has no slider or readout (select only, to save room)', () => {
    const h = bar(true);
    expect(h.querySelector('input[type=range]')).toBeNull();
    expect(h.querySelector('[data-testid=speed-readout]')).toBeNull();
  });
  it('the desktop toolbar still has the full control', () => {
    const h = bar(false);
    expect(h.querySelector('input[type=range]')).not.toBeNull();
    expect(h.querySelectorAll('select[aria-label="Speed preset"]').length).toBe(1);
  });
  it('compact SpeedControl is just the select', () => {
    const h = mount(<SpeedControl speed={1} onChange={noop} running={false} achieved={null} compact />);
    expect(h.querySelector('select')).not.toBeNull(); expect(h.querySelector('input')).toBeNull(); expect(h.querySelector('[data-testid=speed-readout]')).toBeNull();
  });
  it('layout uses logical properties only (RTL safe) and no fixed colours in the compact styles', () => {
    const css = readFileSync('src/index.css', 'utf8');
    const m = css.match(/\.speed-control-compact[^{]*\{[^}]*\}/g) ?? [];
    expect(m.length).toBeGreaterThan(0);
    for (const r of m) { expect(r).not.toMatch(/left|right|#[0-9a-f]{3,6}/i); }
  });
});
