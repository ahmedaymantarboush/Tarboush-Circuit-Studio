import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { MonitorPanel } from '../components/MonitorPanel';
import type { BoardMonitor } from '../simulation/monitor';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const monitor: BoardMonitor = {
  engine: 'avr8js', level: 'emulated', summary: [['PC', '0x0010']],
  groups: [{ id: 'cpu', title: 'CPU', entries: [{ name: 'SREG', value: 0x82, bits: 8, address: 0x5f }] }],
  regions: [{ id: 'flash', label: 'Flash', base: 0, size: 32768, used: 6, readable: true }, { id: 'sram', label: 'SRAM', base: 0x100, size: 2048, readable: false }],
  variables: [{ scope: 'global', name: 'counter', value: '42' }], tasks: [{ name: 'blink', state: 'running' }],
};
const engine = { getBoardMonitor: () => monitor, readBoardMemory: (_b: string, _r: string, _o: number, len: number) => new Uint8Array(len), getComponentMonitor: () => [{ id: 'c1', label: 'LED1', kind: 'led', state: { on: true }, props: {}, pins: [{ id: 'A', label: 'A', type: 'digital', voltage: 3.3, wired: true }] }] };
const text = (el: Element) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const p: string[] = []; let n; while ((n = w.nextNode())) p.push(n.textContent ?? ''); return p.join(' ') + ' ' + [...el.querySelectorAll('[title],[placeholder],[aria-label]')].map((e) => ['title', 'placeholder', 'aria-label'].map((a) => e.getAttribute(a) ?? '').join(' ')).join(' '); };
const ENGLISH_UI = ['Registers', 'Memory', 'Variables', 'Components', 'Value display', 'Name', 'Addr', 'Prev', 'Next', 'Go to address', 'Layout only', 'Filter', 'No tasks', 'Tasks', 'Scope', 'Voltage', 'Wired', 'emulated', 'bytes used', 'No variables', 'No components', 'State', 'Props'];
describe('monitor panel in Arabic', () => {
  it('no English UI labels on any of the four tabs', async () => {
    const h = document.createElement('div'); document.body.appendChild(h);
    await act(async () => { createRoot(h).render(<MonitorPanel lang="AR" boards={[{ id: 'b1', label: 'b1' }]} getEngine={() => engine as never} activeBoardId="b1" />); });
    const all: string[] = [];
    const tabs = [...h.querySelectorAll('.tab-strip .tab-btn')] as HTMLElement[];
    expect(tabs.length).toBe(4);
    for (const tb of tabs) { await act(async () => { tb.click(); }); all.push(text(h)); }
    const joined = all.join(' ');
    expect(ENGLISH_UI.filter((w) => joined.includes(w))).toEqual([]);
  });
  it('EN keeps the English tab names', async () => {
    const h = document.createElement('div'); document.body.appendChild(h);
    await act(async () => { createRoot(h).render(<MonitorPanel boards={[{ id: 'b1', label: 'b1' }]} getEngine={() => engine as never} activeBoardId="b1" />); });
    expect(text(h)).toContain('Registers');
  });
});
