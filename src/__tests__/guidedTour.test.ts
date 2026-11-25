import { beforeEach, describe, expect, it, vi } from 'vitest';

async function mount(props: any) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const mod = await import('../components/GuidedTour');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(mod.GuidedTour as any, props)); });
  const click = async (label: string) => {
    const b = [...host.querySelectorAll('button')].find((x) => x.textContent?.trim() === label) as HTMLButtonElement;
    expect(b, `button ${label}`).toBeTruthy();
    await act(async () => { b.click(); });
  };
  return { host, root, act, click, mod };
}

beforeEach(() => { localStorage.clear(); document.body.innerHTML = ''; });

describe('GuidedTour', () => {
  it('is a modal dialog with a step counter and plain words', async () => {
    const { host } = await mount({ open: true, onClose: () => {} });
    const d = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(d.textContent).toMatch(/Step 1 of \d+/);
    expect(d.textContent).toMatch(/Welcome/);
  });
  it('goes forward and back', async () => {
    const { host, click } = await mount({ open: true, onClose: () => {} });
    await click('Next');
    expect(host.textContent).toMatch(/Step 2 of/);
    await click('Back');
    expect(host.textContent).toMatch(/Step 1 of/);
  });
  it('cannot go back from step 1', async () => {
    const { host } = await mount({ open: true, onClose: () => {} });
    const back = [...host.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Back') as HTMLButtonElement | undefined;
    expect(!back || back.disabled).toBe(true);
  });
  it('Skip closes and remembers, so it does not auto-open again', async () => {
    const onClose = vi.fn();
    const { click, mod } = await mount({ open: true, onClose });
    await click('Skip tour');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mod.hasSeenTour()).toBe(true);
  });
  it('finishing the last step shows Done, closes and remembers', async () => {
    const onClose = vi.fn();
    const { host, click, mod } = await mount({ open: true, onClose });
    const total = Number(/Step 1 of (\d+)/.exec(host.textContent ?? '')![1]);
    for (let i = 1; i < total; i++) await click('Next');
    expect(host.textContent).toMatch(new RegExp(`Step ${total} of ${total}`));
    await click('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mod.hasSeenTour()).toBe(true);
  });
  it('Escape closes it', async () => {
    const onClose = vi.fn();
    const { act } = await mount({ open: true, onClose });
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('renders nothing when closed', async () => {
    const { host } = await mount({ open: false, onClose: () => {} });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });
  it('shouldAutoStartTour is true only on a first visit', async () => {
    const { mod } = await mount({ open: false, onClose: () => {} });
    expect(mod.shouldAutoStartTour()).toBe(true);
    mod.markTourSeen();
    expect(mod.shouldAutoStartTour()).toBe(false);
  });
  it('survives a localStorage that throws', async () => {
    const { mod } = await mount({ open: false, onClose: () => {} });
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(() => mod.hasSeenTour()).not.toThrow();
    spy.mockRestore();
  });
});

describe('Help menu entry', () => {
  it('has "Take the tour" and calls onStartTour', async () => {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react-dom/test-utils');
    const { EditorMenuBar } = await import('../components/EditorMenuBar');
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const noop = () => {};
    const onStartTour = vi.fn();
    const props: any = new Proxy({ projectName: 'p', isMobile: false, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false, simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, showElectricalOverlay: true, snapToGrid: true, canUndo: false, canRedo: false, onStartTour }, { get: (t: any, k: string) => (k in t ? t[k] : noop) });
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(React.createElement(EditorMenuBar as any, props)); });
    const help = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Help') as HTMLButtonElement;
    await act(async () => { help.click(); });
    const item = [...host.querySelectorAll('.dropdown-item')].find((b) => b.textContent === 'Take the tour') as HTMLButtonElement;
    expect(item).toBeTruthy();
    await act(async () => { item.click(); });
    expect(onStartTour).toHaveBeenCalledTimes(1);
    await act(async () => { root.unmount(); });
  });
});
