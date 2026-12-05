// A project saved before the board pin labels went to 11px can have a part or another board under the wider card. This is the
// fixture test the ledger row asks for: only items that were clear at the catalog width and are covered at boardCardWidth are
// reported, the nudge moves them by the width difference, and a project that already overlapped gets no warning.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import saved from './fixtures/saved-project-before-wider-board-cards.json';
import { boardWidthOverlaps, partBox, planNudge } from '../components/boardOverlap';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { boardCardWidth } from '../canvas/boardWidth';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const project = () => JSON.parse(JSON.stringify(saved)) as any;
const F407 = getBoardDefinition('stm32f407-discovery', [], undefined);
const DX = boardCardWidth(F407) - F407.width;

describe('a saved project under the wider board cards', () => {
  it('the fixture is a pre-widening layout: r1 was clear of the card at the catalog width and is under it now', () => {
    expect(DX).toBe(112);
    expect(40 + F407.width).toBe(254); // the old right edge of the f407 card
    expect(40 + boardCardWidth(F407)).toBe(366); // the right edge after the labels widened
    expect(258).toBeGreaterThan(254);
    expect(258).toBeLessThan(366);
  });

  it('reports only what the wider card newly covers, with the width difference as dx', () => {
    expect(boardWidthOverlaps(project())).toEqual([
      { boardId: 'f407', itemId: 'r1', itemKind: 'part', dx: DX },
      { boardId: 'f407', itemId: 'uno', itemKind: 'board', dx: DX },
    ]);
  });

  it('nudging by dx puts every reported item back where it sat relative to the card', () => {
    const p = project();
    for (const o of boardWidthOverlaps(p)) {
      if (o.itemKind === 'part') p.components.find((c: any) => c.id === o.itemId).x += o.dx;
      else p.boards.find((b: any) => b.id === o.itemId).x += o.dx;
    }
    expect(boardWidthOverlaps(p)).toEqual([]);
    expect(p.components.find((c: any) => c.id === 'r1').x).toBe(370);
    expect(p.boards.find((b: any) => b.id === 'uno').x).toBe(372);
  });

  it('an item that was already under the old card is not blamed on the wider card', () => {
    const p = project();
    p.components.push({ id: 'always', kind: 'resistor', x: 100, y: 300 });
    expect(boardWidthOverlaps(p).map((o) => o.itemId)).toEqual(['r1', 'uno']);
  });

  it('a board whose card did not widen reports nothing', () => {
    const p = project();
    p.boards = p.boards.filter((b: any) => b.id !== 'f407');
    p.components = p.components.filter((c: any) => c.id !== 'r1');
    expect(boardWidthOverlaps(p)).toEqual([]);
  });

  it('one item under two widened cards is one item, with the larger width difference', () => {
    const p = project();
    // f407 at 40: old right edge 254, new 366 (dx 112). pro-mini at 100: old 270, new 337 (dx 67). r1 at 320 is clear of both
    // old cards and under both new ones.
    p.boards = [board('f407', 'stm32f407-discovery', 40, 40), board('mini', 'arduino-pro-mini-5v', 100, 40)];
    p.components = [{ id: 'r1', kind: 'resistor', x: 320, y: 100 }];
    expect(boardWidthOverlaps(p)).toEqual([{ boardId: 'f407', itemId: 'r1', itemKind: 'part', dx: 112 }]);
  });

  it('a turned part is measured with its swapped box', () => {
    expect(partBox({ x: 0, y: 0, rotation: 90 }, { width: 92, height: 44 })).toEqual({ x: 0, y: 0, w: 44, h: 92 });
  });
});

describe('the nudge moves only what has somewhere to go, and carries the wires', () => {
  it('a wire keeps its shape with the part it belongs to, and a wire elsewhere is left alone', () => {
    const p = project();
    p.wires = [
      { id: 'w1', from: { nodeId: 'r1', pinId: 'A' }, to: { nodeId: 'd1', pinId: 'A' }, waypoints: [{ x: 300, y: 400 }, { x: 320, y: 460 }] },
      { id: 'w2', from: { nodeId: 'd1', pinId: 'B' }, to: { nodeId: 'r2', pinId: 'A' }, waypoints: [{ x: 700, y: 150 }] },
      { id: 'w3', from: { nodeId: 'd1', pinId: 'C' }, to: { nodeId: 'r2', pinId: 'B' } },
    ];
    const wires: Array<{ id: string; wps: Array<{ x: number; y: number }> }> = [];
    const { host } = mount(p, { onUpdateWire: (id: string, wps: any) => wires.push({ id, wps }) });
    const nudge = [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Nudge right')) as HTMLButtonElement;
    act(() => { nudge.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    // r1 moves by DX, so its bends move with it; w2 is on d1 and r2, which do not move, and w3 has no bends to carry.
    expect(wires).toEqual([{ id: 'w1', wps: [{ x: 300 + DX, y: 400 }, { x: 320 + DX, y: 460 }] }]);
  });

  it('an item whose new place is taken stays where it is, and the notice names what is in the way', () => {
    const p = project();
    // r1 sits at 258 and its destination is 370..462 at y 500..544; this part is already there.
    p.components.push({ id: 'blocker', kind: 'resistor', x: 380, y: 500 });
    expect(planNudge(p, boardWidthOverlaps(p))).toEqual({
      movable: [{ boardId: 'f407', itemId: 'uno', itemKind: 'board', dx: DX }],
      blocked: [{ itemId: 'r1', itemKind: 'part', hits: ['blocker'] }],
    });
    const { host, moved } = mount(p);
    const line = host.querySelector('[data-testid="board-width-overlap-blocked"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(line.textContent).toContain('Not moved: r1 would land on blocker.');
    const nudge = [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Nudge right')) as HTMLButtonElement;
    act(() => { nudge.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(moved).toEqual([{ id: 'uno', x: 372, y: 40 }]);
  });

  it('says which item it left alone in Arabic and MSA, with the id isolated for the right-to-left line', () => {
    const p = project();
    p.components.push({ id: 'blocker', kind: 'resistor', x: 380, y: 500 });
    for (const lang of ['AR', 'MSA']) {
      const { host } = mount(p, { lang });
      const line = host.querySelector('[data-testid="board-width-overlap-blocked"]') as HTMLElement;
      expect(line, lang).toBeTruthy();
      expect(/[\u0600-\u06FF]/.test(line.textContent ?? ''), lang).toBe(true);
      expect(line.textContent ?? '', lang).toContain('\u2068r1\u2069');
      expect(line.textContent ?? '', lang).not.toContain('Not moved');
      document.body.innerHTML = '';
    }
  });

  it('two items that would land on each other are both left alone, so the answer does not depend on order', () => {
    const p = project();
    // r1 at 258 and uno at 260 both move by DX: r1 to 370 and the uno card to 372, which is the same place.
    p.boards = [board('f407', 'stm32f407-discovery', 40, 40)];
    p.components = [
      { id: 'r1', kind: 'resistor', x: 258, y: 40 },
      { id: 'r9', kind: 'resistor', x: 258, y: 40 },
    ];
    const plan = planNudge(p, boardWidthOverlaps(p));
    expect(plan.blocked.map((b) => b.itemId).sort()).toEqual(['r1', 'r9']);
    expect(plan.movable).toEqual([]);
  });
});

const CANVAS_PROPS: Record<string, unknown> = { customBoards: [], customComponents: [], selectedNodeId: null, selectedWireId: null, isRunning: false };const telemetry = { nodeVoltages: {}, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 } as any;

const board = (id: string, boardKind: string, x: number, y: number) => ({ id, boardKind, x, y, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] });

function mount(p: any, extra: Record<string, unknown> = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const moved: Array<{ id: string; x: number; y: number }> = [];
  const root = createRoot(host);
  const Canvas = CircuitCanvas as unknown as React.ComponentType<any>;
  const render = (proj: any) => {
    act(() => {
      root.render(
        <Canvas
          project={proj}
          telemetry={telemetry}
          peripheralState={{}}
          onMoveComponent={(id: string, x: number, y: number) => moved.push({ id, x, y })}
          onMoveBoard={(id: string, x: number, y: number) => moved.push({ id, x, y })}
          {...CANVAS_PROPS}
          {...extra}
        />
      );
    });
  };
  render(p);
  return { host, moved, render };
}

describe('the overlap notice in the canvas', () => {
  it('shows one line with the count and the two items it covers', () => {
    const { host } = mount(project());
    const notice = host.querySelector('[data-testid="board-width-overlap"]') as HTMLElement;
    expect(notice).toBeTruthy();
    expect(notice.textContent).toContain('2 items now sit under a board card that got wider.');
    expect(notice.getAttribute('title')).toBe('r1 -> f407, uno -> f407');
  });

  it('nudges every reported item right by the width difference', () => {
    const { host, moved } = mount(project());
    const nudge = [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Nudge right')) as HTMLButtonElement;
    expect(nudge).toBeTruthy();
    act(() => { nudge.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(moved).toEqual([
      { id: 'r1', x: 370, y: 500 },
      { id: 'uno', x: 372, y: 40 },
    ]);
  });

  it('the nudge is one undo step, and each item moves once', () => {
    const gesture = vi.fn();
    const { host, moved } = mount(project(), { onBeginGesture: gesture });
    const nudge = [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Nudge right')) as HTMLButtonElement;
    act(() => { nudge.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(gesture).toHaveBeenCalledTimes(1);
    expect(moved).toEqual([
      { id: 'r1', x: 370, y: 500 },
      { id: 'uno', x: 372, y: 40 },
    ]);
  });

  it('Hide keeps quiet for the same overlaps and speaks again for a new set', () => {
    const { host, render } = mount(project());
    const hide = [...host.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Hide') as HTMLButtonElement;
    act(() => { hide.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.querySelector('[data-testid="board-width-overlap"]')).toBeNull();
    const next = project();
    next.boards = next.boards.filter((b: any) => b.id === 'f407');
    render(next);
    const notice = host.querySelector('[data-testid="board-width-overlap"]') as HTMLElement;
    expect(notice).toBeTruthy();
    expect(notice.textContent).toContain('One item now sits under a board card that got wider.');
  });

  it('stays quiet on a project with no newly covered item', () => {
    const p = project();
    p.components = p.components.filter((c: any) => c.id === 'r2');
    p.boards = p.boards.filter((b: any) => b.id === 'f407');
    const { host } = mount(p);
    expect(host.querySelector('[data-testid="board-width-overlap"]')).toBeNull();
  });

  it('reads in Egyptian Arabic and MSA with the nudge button translated', () => {
    for (const [lang, nudge] of [['AR', 'حرّكهم يمين'], ['MSA', 'حرّكها يمينًا']]) {
      const { host } = mount(project(), { lang });
      const notice = host.querySelector('[data-testid="board-width-overlap"]') as HTMLElement;
      expect(notice.textContent, lang).toContain(nudge);
      expect(/[\u0600-\u06FF]/.test(notice.textContent ?? ''), lang).toBe(true);
      expect(notice.textContent ?? '', lang).not.toMatch(/items now sit/);
      document.body.innerHTML = '';
    }
  });
});
