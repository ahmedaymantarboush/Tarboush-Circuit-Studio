import { describe, expect, it } from 'vitest';
import { PLAIN_LABELS } from '../services/plainLabels';

async function visibleText(isMobile: boolean) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { EditorMenuBar } = await import('../components/EditorMenuBar');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const noop = () => {};
  const base: any = new Proxy(
    { projectName: 'p', isMobile, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false,
      simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, showElectricalOverlay: true,
      snapToGrid: true, canUndo: true, canRedo: true },
    { get: (t: any, k: string) => (k in t ? t[k] : noop) }
  );
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(EditorMenuBar as any, base)); });
  const text = host.textContent ?? '';
  const buttons = [...host.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
  await act(async () => { root.unmount(); });
  return { text, buttons };
}

describe('plain-language labels', () => {
  it('every label is short and jargon-free', () => {
    const banned = /\b(sdkconfig|MCU|netlist|pre-?flight|webserial|mqtt|\.hex)\b/i;
    for (const [key, label] of Object.entries(PLAIN_LABELS)) {
      expect(label.length, key).toBeLessThanOrEqual(22);
      expect(label, key).not.toMatch(banned);
    }
  });
  it('desktop toolbar shows the plain labels', async () => {
    const { buttons } = await visibleText(false);
    for (const l of [PLAIN_LABELS.check, PLAIN_LABELS.checkCircuit, PLAIN_LABELS.addPart, PLAIN_LABELS.loadFirmware, PLAIN_LABELS.libraries, PLAIN_LABELS.buildPart, PLAIN_LABELS.buildChip, PLAIN_LABELS.sendToBoard, PLAIN_LABELS.aiHelp, PLAIN_LABELS.addBoard]) {
      expect(buttons.some((b) => b.includes(l)), l).toBe(true);
    }
  });
  it('phone toolbar shows the plain labels', async () => {
    const { buttons } = await visibleText(true);
    for (const l of [PLAIN_LABELS.addPart, PLAIN_LABELS.loadFirmware, PLAIN_LABELS.aiHelp]) {
      expect(buttons.some((b) => b.includes(l)), l).toBe(true);
    }
  });
  it('undo and redo are labelled in words for screen readers and tooltips', async () => {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react-dom/test-utils');
    const { EditorMenuBar } = await import('../components/EditorMenuBar');
    const noop = () => {};
    const props: any = new Proxy({ projectName: 'p', isMobile: false, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false, simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, showElectricalOverlay: true, snapToGrid: true, canUndo: true, canRedo: true }, { get: (t: any, k: string) => (k in t ? t[k] : noop) });
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(React.createElement(EditorMenuBar as any, props)); });
    expect(host.querySelector('button[aria-label="Undo"]')).toBeTruthy();
    expect(host.querySelector('button[aria-label="Redo"]')).toBeTruthy();
    await act(async () => { root.unmount(); });
  });
});
