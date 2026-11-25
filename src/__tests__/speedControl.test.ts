import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

async function mount(props: Record<string, unknown>) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { SpeedControl } = await import('../components/SpeedControl');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(SpeedControl, props as any)); });
  return { host, act };
}
const setValue = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
};

describe('SpeedControl', () => {
  it('shows the measured speed, not the requested one', async () => {
    const { host } = await mount({ speed: 10, onChange: vi.fn(), running: true, achieved: 3.84 });
    expect(host.querySelector('[data-testid=speed-readout]')!.textContent).toBe('running 3.8x (target 10x, machine limit)');
  });
  it('says paused when paused and starting before the first measurement', async () => {
    expect((await mount({ speed: 1, onChange: vi.fn(), running: false, achieved: null })).host.querySelector('[data-testid=speed-readout]')!.textContent).toBe('paused');
    expect((await mount({ speed: 1, onChange: vi.fn(), running: true, achieved: null })).host.querySelector('[data-testid=speed-readout]')!.textContent).toBe('starting');
  });
  it('slider emits log-scaled speeds and its top stop is max', async () => {
    const onChange = vi.fn();
    const { host, act } = await mount({ speed: 1, onChange, running: true, achieved: 1 });
    const slider = host.querySelector('input[type=range]') as HTMLInputElement;
    expect(slider.max).toBe('401');
    await act(async () => setValue(slider, '0'));
    await act(async () => setValue(slider, '401'));
    expect(onChange.mock.calls[0][0]).toBeCloseTo(0.001, 6);
    expect(onChange.mock.calls[1][0]).toBe(Infinity);
  });
  it('presets include the old 0.5x/1x/2x/4x and max, and a preset change calls onChange', async () => {
    const onChange = vi.fn();
    const { host, act } = await mount({ speed: 1, onChange, running: false, achieved: null });
    const sel = host.querySelector('select') as HTMLSelectElement;
    const labels = [...sel.options].map((o) => o.textContent);
    expect(labels).toEqual(expect.arrayContaining(['0.5x', '1x', '2x', '4x', 'Max', '0.001x']));
    await act(async () => setValue(sel, '0.01'));
    await act(async () => setValue(sel, 'Infinity'));
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([0.01, Infinity]);
  });
  it('a slider value between presets shows as its own option', async () => {
    const { host } = await mount({ speed: 0.05, onChange: vi.fn(), running: false, achieved: null });
    expect((host.querySelector('select') as HTMLSelectElement).selectedOptions[0].textContent).toBe('0.05x');
  });
  it('has accessible names and a text value', async () => {
    const { host } = await mount({ speed: 0.05, onChange: vi.fn(), running: true, achieved: 0.05 });
    expect(host.querySelector('[role=group]')!.getAttribute('aria-label')).toBe('Simulation speed');
    expect(host.querySelector('input[type=range]')!.getAttribute('aria-valuetext')).toBe('0.05x of real time');
  });
});

describe('speed control styling', () => {
  const css = readFileSync('src/index.css', 'utf8');
  it('uses theme variables only (no hard-coded dark colours) so light and dark both work', () => {
    const block = css.slice(css.indexOf('.speed-control'), css.indexOf('/* end speed-control */'));
    expect(block.length).toBeGreaterThan(100);
    expect(block).not.toMatch(/#0[0-9a-f]{5}\b|#1[0-9a-f]{5}\b/i);
    expect(block).toContain('var(--bg-elevated)');
    expect(block).toContain('var(--text-main)');
  });
  it('has 44px touch targets on coarse pointers', () => {
    const coarse = css.slice(css.indexOf('@media (pointer: coarse)'));
    expect(coarse).toMatch(/\.speed-select[\s\S]*?min-height: 44px/);
    expect(coarse).toMatch(/\.speed-slider[\s\S]*?min-height: 44px/);
  });
});
