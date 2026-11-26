import { describe, expect, it, vi } from 'vitest';

// Real render of CircuitCanvas: two resistors joined by one wire, and the electrical overlay on or off.
async function render(overlay: boolean, voltages: Record<string, number>, waypoints?: { x: number; y: number }[]) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { CircuitCanvas } = await import('../components/CircuitCanvas');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const noop = () => {};
  const project: any = {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', boards: [], fileGroups: {}, activeBoardId: '',
    components: [{ id: 'r1', kind: 'resistor', x: 100, y: 100 }, { id: 'r2', kind: 'resistor', x: 400, y: 300 }],
    wires: [{ id: 'w1', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'r2', pinId: 'A' }, color: '#22c55e', waypoints }],
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(CircuitCanvas as any, {
      project,
      telemetry: { nodeVoltages: voltages, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 },
      peripheralState: { lcdLines: {}, oledText: {}, servoAngles: {}, neopixels: {}, cameras: {}, oledFrames: {} },
      customBoards: [], customComponents: [], selectedNodeId: null, selectedWireId: null, isRunning: false, showElectricalOverlay: overlay,
      onSelectWire: noop, onMoveBoard: noop, onRotateComponent: noop, onDeleteNode: noop, onDeleteWire: noop, onAddWire: noop, onSelectNode: noop, onMoveComponent: noop,
      onUpdateCompProp: noop, onDuplicateComp: noop, onEditComponent: noop, onOpenDatasheet: noop, onOpenHexUpload: noop, onDropFirmwareFile: noop, onSmartAutoWire: noop, snapToGrid: false,
    }));
  });
  return { host, root, act };
}

describe('CircuitCanvas voltage tags (real render)', () => {
  it('overlay off: no tag is drawn', async () => {
    const { host } = await render(false, { 'r1:B': 3.3 });
    expect(host.querySelectorAll('[data-wire-chip]').length).toBe(0);
    expect(host.querySelector('path[stroke="#22c55e"], path[stroke]')).not.toBeNull(); // the wire itself is still there
  });
  it('overlay on: one tag, FROM-pin voltage, drawn after (above) every wire', async () => {
    const { host } = await render(true, { 'r1:B': 3.3, 'r2:A': 0.4 });
    const chips = host.querySelectorAll('[data-wire-chip]');
    expect(chips.length).toBe(1); expect(chips[0].textContent).toBe('3.3V');
    const svg = chips[0].closest('svg')!;
    const all = [...svg.querySelectorAll('g[data-wire-chip], path')];
    const lastPath = all.map((n) => n.tagName).lastIndexOf('path'); const firstChip = all.findIndex((n) => n.hasAttribute('data-wire-chip'));
    expect(firstChip).toBeGreaterThan(lastPath - 0); // every wire path comes before the tag
  });
  it('tag sits on the middle bend when the wire has bends', async () => {
    const { host } = await render(true, {}, [{ x: 250, y: 120 }]);
    expect(host.querySelector('[data-wire-chip]')!.getAttribute('transform')).toBe('translate(250, 120)');
  });
});
