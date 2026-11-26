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

import { wireChipsFor } from '../components/WireValueChips';
describe('wireChipsFor (what the canvas feeds the chips)', () => {
  const pins = new Map([['a:p1', { x: 0, y: 0 }], ['b:p2', { x: 100, y: 40 }], ['c:p3', { x: 10, y: 10 }]]);
  const wire = (id: string, from: string, to: string, waypoints?: { x: number; y: number }[]) => ({ id, from: { nodeId: from.split(':')[0], pinId: from.split(':')[1] }, to: { nodeId: to.split(':')[0], pinId: to.split(':')[1] }, waypoints }) as never;
  it('uses the voltage of the FROM pin, not the to pin', () => {
    const [c] = wireChipsFor([wire('w1', 'a:p1', 'b:p2')], pins, { 'a:p1': 3.3, 'b:p2': 0.4 });
    expect(c.v).toBe(3.3);
    const [d] = wireChipsFor([wire('w2', 'b:p2', 'a:p1')], pins, { 'a:p1': 3.3, 'b:p2': 0.4 });
    expect(d.v).toBe(0.4);
  });
  it('sits at the middle of a wire with no bends, and at the middle bend when there are some', () => {
    expect(wireChipsFor([wire('w1', 'a:p1', 'b:p2')], pins, {})[0]).toMatchObject({ id: 'w1', x: 50, y: 20 });
    expect(wireChipsFor([wire('w1', 'a:p1', 'b:p2', [{ x: 7, y: 9 }])], pins, {})[0]).toMatchObject({ x: 7, y: 9 });
  });
  it('a missing voltage reads 0, and a wire with an unknown pin gets no chip', () => {
    const out = wireChipsFor([wire('w1', 'a:p1', 'c:p3'), wire('w2', 'a:p1', 'zz:p9')], pins, {});
    expect(out.length).toBe(1); expect(out[0].v).toBe(0);
  });
  it('the canvas shows no chips when the electrical overlay is off', () => {
    const src = readFileSync('src/components/CircuitCanvas.tsx', 'utf8');
    expect(src).toMatch(/\{showElectricalOverlay && \(\s*<WireValueChips chips=\{wireChipsFor\(/);
  });
});
