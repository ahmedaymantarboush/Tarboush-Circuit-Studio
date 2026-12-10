// A board whose kind nothing defines is drawn as a neutral card carrying the note: no title block, no family label, no
// language chip, no MCU die. Its wires are kept, and a wire whose board end has no pin is drawn to the card's edge
// instead of being dropped.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { boardCardWidth } from '../canvas/boardWidth';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const CANVAS_PROPS: Record<string, unknown> = { customBoards: [], customComponents: [], selectedNodeId: null, selectedWireId: null, isRunning: false };
const telemetry = { nodeVoltages: {}, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 } as any;

const project = () => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'Unknown board demo', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'no-such-board', x: 40, y: 40, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'sketch.ino', content: '' }] },
  components: [{ id: 'r1', kind: 'resistor', x: 420, y: 240 }],
  // A wire drawn on the board before its kind was lost: the board end has no pin any more.
  wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'D13' }, to: { nodeId: 'r1', pinId: 'A' } }],
});

function mount(p: any) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const Canvas = CircuitCanvas as unknown as React.ComponentType<any>;
  act(() => {
    root.render(<Canvas project={p} telemetry={telemetry} peripheralState={{}} {...CANVAS_PROPS} />);
  });
  return { host, root };
}

describe('an unresolved board on the canvas', () => {
  it('draws the note and nothing else on the card: no title, family label, language chip or MCU die', () => {
    const { host } = mount(project());
    const card = host.querySelector('.board-card') as HTMLElement;
    expect(card, 'the card is drawn').toBeTruthy();
    const text = card.textContent ?? '';
    expect(text).toContain('Board not found');
    expect(text).toContain('no-such-board is not a catalog kind, so this board is not drawn as another one.');
    // The four pieces of chrome the card used to draw under the note: nothing but the note is on the card at all.
    expect(card.children).toHaveLength(1);
    expect(text, 'no MCU die').not.toContain('MCU');
    expect(text, 'no language chip').not.toContain('ARDUINO');
    expect(card.querySelectorAll('.chip'), 'no chips of any kind').toHaveLength(0);
    expect(text).toBe('Board not foundno-such-board is not a catalog kind, so this board is not drawn as another one.');
  });

  it('keeps the wire and draws its board end to the card edge, since the board has no pin to end on', () => {
    const { host } = mount(project());
    const wire = host.querySelector('g[data-wire-id="w1"]');
    expect(wire, 'the wire is drawn, not dropped').toBeTruthy();
    const path = wire!.querySelector('path') as SVGPathElement;
    const d = path.getAttribute('d') ?? '';
    const first = d.match(/^M\s+(-?[\d.]+)\s+(-?[\d.]+)/);
    expect(first, `the path starts at a point (${d})`).toBeTruthy();
    const def = getBoardDefinition('no-such-board', [], undefined);
    const x0 = 40, y0 = 40, w = boardCardWidth(def), h = def.height;
    const x = Number(first![1]), y = Number(first![2]);
    const onEdge = Math.abs(x - x0) <= 1 || Math.abs(x - (x0 + w)) <= 1 || Math.abs(y - y0) <= 1 || Math.abs(y - (y0 + h)) <= 1;
    expect(onEdge, `(${x}, ${y}) sits on the card ${w}x${h} at ${x0},${y0}`).toBe(true);
    expect(x).toBeGreaterThanOrEqual(x0 - 1);
    expect(x).toBeLessThanOrEqual(x0 + w + 1);
    expect(y).toBeGreaterThanOrEqual(y0 - 1);
    expect(y).toBeLessThanOrEqual(y0 + h + 1);
  });
});
