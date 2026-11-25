import { describe, expect, it } from 'vitest';

describe('phone: tour is reachable from the Tools tab', () => {
  it('opens the tour from a button and uses plain labels there', async () => {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react-dom/test-utils');
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    window.location.hash = '#/editor';
    const { default: App } = await import('../App');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(React.createElement(App)); });
    const btn = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
    // first visit: the tour opens by itself; skip it
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    await act(async () => { btn('Skip tour')!.click(); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => { btn('Tools')!.click(); });
    expect(btn('Check circuit')).toBeTruthy();
    expect(btn('Load firmware')).toBeTruthy();
    expect(btn('Build a part')).toBeTruthy();
    const tour = btn('Take the tour');
    expect(tour).toBeTruthy();
    await act(async () => { tour!.click(); });
    expect(document.querySelector('[role="dialog"]')?.textContent).toMatch(/Step 1 of/);
    await act(async () => { root.unmount(); });
  }, 30000);
});
