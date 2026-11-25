import { describe, expect, it, vi } from 'vitest';

async function mount() {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { CircuitCanvas } = await import('../components/CircuitCanvas');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const onUpdateCompProp = vi.fn();
  const onMoveComponent = vi.fn();
  const onSelectNode = vi.fn();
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
      onSelectNode, onSelectWire: noop, onMoveBoard: noop, onMoveComponent, onRotateComponent: noop,
      onDeleteNode: noop, onDeleteWire: noop, onAddWire: noop, onUpdateCompProp, onDuplicateComp: noop,
      onEditComponent: noop, onOpenDatasheet: noop, onOpenHexUpload: noop, onDropFirmwareFile: noop, onSmartAutoWire: noop,
    }));
  });
  const btn = host.querySelector('button[title="Hold to press button"]') as HTMLButtonElement;
  return { act, root, host, btn, onUpdateCompProp, onMoveComponent, onSelectNode };
}

const touch = (type: string) => {
  const e = new Event(type, { bubbles: true, cancelable: true }) as any;
  e.touches = type === 'touchend' ? [] : [{ clientX: 10, clientY: 10 }];
  e.changedTouches = [{ clientX: 10, clientY: 10 }];
  return e;
};

describe('canvas touch: pushbutton on a phone', () => {
  it('holds while the finger is down and releases on lift', async () => {
    const { act, btn, onUpdateCompProp, root } = await mount();
    expect(btn).toBeTruthy();
    await act(async () => { btn.dispatchEvent(touch('touchstart')); });
    expect(onUpdateCompProp).toHaveBeenCalledWith('btn1', 'pressed', true);
    expect(onUpdateCompProp).not.toHaveBeenCalledWith('btn1', 'pressed', false);
    await act(async () => { btn.dispatchEvent(touch('touchend')); });
    expect(onUpdateCompProp).toHaveBeenLastCalledWith('btn1', 'pressed', false);
    await act(async () => { root.unmount(); });
  });
  it('does not start dragging the part when pressing the button', async () => {
    const { act, btn, onMoveComponent, root } = await mount();
    await act(async () => { btn.dispatchEvent(touch('touchstart')); });
    await act(async () => { btn.dispatchEvent(touch('touchmove')); });
    expect(onMoveComponent).not.toHaveBeenCalled();
    await act(async () => { btn.dispatchEvent(touch('touchend')); });
    await act(async () => { root.unmount(); });
  });
  it('cancels the press if the touch is cancelled (no stuck button)', async () => {
    const { act, btn, onUpdateCompProp, root } = await mount();
    await act(async () => { btn.dispatchEvent(touch('touchstart')); });
    await act(async () => { btn.dispatchEvent(touch('touchcancel')); });
    expect(onUpdateCompProp).toHaveBeenLastCalledWith('btn1', 'pressed', false);
    await act(async () => { root.unmount(); });
  });
});
