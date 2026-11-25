import { describe, expect, it, vi } from 'vitest';

async function mount() {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { CircuitCanvas } = await import('../components/CircuitCanvas');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const fns = {
    onUpdateCompProp: vi.fn(), onMoveComponent: vi.fn(), onSelectNode: vi.fn(), onBeginGesture: vi.fn(),
  };
  const noop = () => {};
  const project: any = {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', boards: [], fileGroups: {},
    components: [{ id: 'btn1', kind: 'pushbutton', x: 100, y: 100 }],
    wires: [], activeBoardId: '',
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(CircuitCanvas as any, {
      project,
      telemetry: { nodeVoltages: {}, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 },
      peripheralState: { lcdLines: {}, oledText: {}, servoAngles: {}, neopixels: {}, cameras: {}, oledFrames: {} },
      customBoards: [], customComponents: [], selectedNodeId: null, selectedWireId: null, isRunning: false, isMobile: true,
      onSelectWire: noop, onMoveBoard: noop, onRotateComponent: noop, onDeleteNode: noop, onDeleteWire: noop, onAddWire: noop,
      onDuplicateComp: noop, onEditComponent: noop, onOpenDatasheet: noop, onOpenHexUpload: noop, onDropFirmwareFile: noop,
      onSmartAutoWire: noop, snapToGrid: false, ...fns,
    }));
  });
  const container = host.firstElementChild as HTMLElement;
  const btn = host.querySelector('button[title="Hold to press button"]') as HTMLButtonElement;
  // the component box is the button's ancestor that is absolutely positioned at (100,100)
  const comp = [...host.querySelectorAll('div')].find((d) => (d as HTMLElement).style.left === '100px' && (d as HTMLElement).style.top === '100px') as HTMLElement;
  const zoom = () => Number(/(\d+)%/.exec(host.textContent ?? '')![1]) / 100;
  return { act, root, host, container, btn, comp, zoom, ...fns };
}

const ptr = (type: string, o: { id?: number; x?: number; y?: number; kind?: string } = {}) => {
  const Ctor: any = (window as any).PointerEvent ?? MouseEvent;
  const e = new Ctor(type, { bubbles: true, cancelable: true, clientX: o.x ?? 0, clientY: o.y ?? 0, button: 0 });
  Object.defineProperty(e, 'pointerId', { value: o.id ?? 1 });
  Object.defineProperty(e, 'pointerType', { value: o.kind ?? 'touch' });
  return e as Event;
};

describe('canvas pointer: dragging a part', () => {
  it('moves the part by the finger delta divided by zoom', async () => {
    const m = await mount();
    const z = m.zoom();
    await m.act(async () => { m.comp.dispatchEvent(ptr('pointerdown', { x: 50, y: 50 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { x: 50 + 60, y: 50 + 30 })); });
    const [id, x, y] = m.onMoveComponent.mock.calls.at(-1)!;
    expect(id).toBe('btn1');
    expect(x).toBeCloseTo(100 + 60 / z, 0);
    expect(y).toBeCloseTo(100 + 30 / z, 0);
    await m.act(async () => { m.root.unmount(); });
  });
  it('announces the start of a drag once, and not for a plain tap', async () => {
    const m = await mount();
    await m.act(async () => { m.comp.dispatchEvent(ptr('pointerdown', { x: 50, y: 50 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointerup', { x: 50, y: 50 })); });
    expect(m.onBeginGesture).not.toHaveBeenCalled();
    await m.act(async () => { m.comp.dispatchEvent(ptr('pointerdown', { x: 50, y: 50 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { x: 60, y: 50 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { x: 70, y: 50 })); });
    expect(m.onBeginGesture).toHaveBeenCalledTimes(1);
    await m.act(async () => { m.root.unmount(); });
  });
  it('stops following the finger after pointerup and after pointercancel', async () => {
    for (const end of ['pointerup', 'pointercancel']) {
      const m = await mount();
      await m.act(async () => { m.comp.dispatchEvent(ptr('pointerdown', { x: 50, y: 50 })); });
      await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { x: 70, y: 50 })); });
      await m.act(async () => { m.container.dispatchEvent(ptr(end, { x: 70, y: 50 })); });
      const n = m.onMoveComponent.mock.calls.length;
      await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { x: 200, y: 200 })); });
      expect(m.onMoveComponent.mock.calls.length, end).toBe(n);
      await m.act(async () => { m.root.unmount(); });
    }
  });
  it('ignores moves from a different pointer than the one dragging', async () => {
    const m = await mount();
    await m.act(async () => { m.comp.dispatchEvent(ptr('pointerdown', { id: 1, x: 50, y: 50 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { id: 2, x: 90, y: 50 })); });
    expect(m.onMoveComponent).not.toHaveBeenCalled();
    await m.act(async () => { m.root.unmount(); });
  });
});

describe('canvas pointer: zoom', () => {
  it('two fingers spreading apart zoom in; the second finger never starts a part drag', async () => {
    const m = await mount();
    const z0 = m.zoom();
    await m.act(async () => { m.container.dispatchEvent(ptr('pointerdown', { id: 1, x: 150, y: 200 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointerdown', { id: 2, x: 250, y: 200 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { id: 2, x: 350, y: 200 })); });
    expect(m.zoom()).toBeGreaterThan(z0);
    expect(m.onMoveComponent).not.toHaveBeenCalled();
    await m.act(async () => { m.root.unmount(); });
  });
  it('mouse wheel zooms and prevents the page from scrolling', async () => {
    const m = await mount();
    const z0 = m.zoom();
    const w = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120, clientX: 100, clientY: 100 });
    await m.act(async () => { m.container.dispatchEvent(w); });
    expect(w.defaultPrevented).toBe(true);
    expect(m.zoom()).toBeGreaterThan(z0);
    await m.act(async () => { m.root.unmount(); });
  });
});

describe('canvas pointer: pushbutton on a phone', () => {
  it('holds while the finger is down and releases on lift', async () => {
    const m = await mount();
    await m.act(async () => { m.btn.dispatchEvent(ptr('pointerdown', { x: 10, y: 10 })); });
    expect(m.onUpdateCompProp).toHaveBeenCalledWith('btn1', 'pressed', true);
    expect(m.onUpdateCompProp).not.toHaveBeenCalledWith('btn1', 'pressed', false);
    await m.act(async () => { m.btn.dispatchEvent(ptr('pointerup', { x: 10, y: 10 })); });
    expect(m.onUpdateCompProp).toHaveBeenLastCalledWith('btn1', 'pressed', false);
    await m.act(async () => { m.root.unmount(); });
  });
  it('does not drag the part, and releases on cancel', async () => {
    const m = await mount();
    await m.act(async () => { m.btn.dispatchEvent(ptr('pointerdown', { x: 10, y: 10 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { x: 80, y: 10 })); });
    expect(m.onMoveComponent).not.toHaveBeenCalled();
    await m.act(async () => { m.btn.dispatchEvent(ptr('pointercancel', { x: 10, y: 10 })); });
    expect(m.onUpdateCompProp).toHaveBeenLastCalledWith('btn1', 'pressed', false);
    await m.act(async () => { m.root.unmount(); });
  });
});

describe('canvas pointer: pinch when a finger lands on a pin or button', () => {
  it('still zooms if the first finger is on the push button', async () => {
    const m = await mount();
    const z0 = m.zoom();
    await m.act(async () => { m.btn.dispatchEvent(ptr('pointerdown', { id: 1, x: 100, y: 200 })); });
    await m.act(async () => { m.container.dispatchEvent(ptr('pointerdown', { id: 2, x: 140, y: 200 })); });
    for (let i = 1; i <= 5; i++) {
      await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { id: 1, x: 100 - i * 10, y: 200 })); });
      await m.act(async () => { m.container.dispatchEvent(ptr('pointermove', { id: 2, x: 140 + i * 10, y: 200 })); });
    }
    expect(m.zoom()).toBeGreaterThan(z0);
    await m.act(async () => { m.root.unmount(); });
  });
});

describe('canvas pointer: cursor leaves the canvas mid-drag', () => {
  it('keeps dragging and ends the drag when the mouse is released outside the canvas', async () => {
    const m = await mount();
    await m.act(async () => { m.comp.dispatchEvent(ptr('pointerdown', { kind: 'mouse', x: 50, y: 50 })); });
    // e.g. the inspector panel opens under the cursor: moves now land outside the canvas
    await m.act(async () => { document.body.dispatchEvent(ptr('pointermove', { kind: 'mouse', x: 110, y: 80 })); });
    expect(m.onMoveComponent).toHaveBeenCalled();
    await m.act(async () => { document.body.dispatchEvent(ptr('pointerup', { kind: 'mouse', x: 110, y: 80 })); });
    m.onMoveComponent.mockClear();
    await m.act(async () => { document.body.dispatchEvent(ptr('pointermove', { kind: 'mouse', x: 200, y: 200 })); });
    expect(m.onMoveComponent).not.toHaveBeenCalled();
    await m.act(async () => { m.root.unmount(); });
  });
});
