import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { WireValueChips } from '../components/WireValueChips';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
describe('wire value chips', () => {
  it('draws one chip per wire at its point, with the voltage to one decimal', () => {
    const host = document.createElement('div'); const root = createRoot(host);
    act(() => root.render(<svg><WireValueChips chips={[{ id: 'a', x: 10, y: 20, v: 3.3 }, { id: 'b', x: 5, y: 6, v: 0 }]} /></svg>));
    const g = [...host.querySelectorAll('[data-wire-chip]')]; expect(g.length).toBe(2);
    expect(g[0].getAttribute('transform')).toBe('translate(10, 20)'); expect(g[0].textContent).toBe('3.3V'); expect(g[1].textContent).toBe('0.0V');
  });
  it('marks a high wire as live and ignores pointer events', () => {
    const host = document.createElement('div'); const root = createRoot(host);
    act(() => root.render(<svg><WireValueChips chips={[{ id: 'a', x: 0, y: 0, v: 3.3 }, { id: 'b', x: 0, y: 0, v: 1 }]} /></svg>));
    const g = [...host.querySelectorAll('[data-wire-chip]')];
    expect(g[0].getAttribute('data-live')).toBe('true'); expect(g[1].getAttribute('data-live')).toBe('false'); expect((g[0] as SVGElement).style.pointerEvents).toBe('none');
  });
  it('the canvas draws the chips after every wire, so another wire never covers a chip', () => {
    const src = readFileSync('src/components/CircuitCanvas.tsx', 'utf8');
    const wires = src.indexOf('{project.wires.map((w) => {'); const chips = src.indexOf('<WireValueChips');
    expect(wires).toBeGreaterThan(0); expect(chips).toBeGreaterThan(wires);
    const wireBlock = src.slice(wires, chips); expect(wireBlock).not.toMatch(/<text[^>]*>\s*\{v1\.toFixed/);
  });
});
