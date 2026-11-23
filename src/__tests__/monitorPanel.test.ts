import { describe, it, expect, vi } from 'vitest';
import type { BoardMonitor } from '../simulation/monitor';

const monitor: BoardMonitor = {
  engine: 'avr8js',
  level: 'emulated',
  summary: [['PC', '0x0010'], ['Clock', '16 MHz']],
  groups: [{ id: 'cpu', title: 'CPU', entries: [{ name: 'SREG', value: 0x82, bits: 8, address: 0x5f, note: 'I z n v s h t c' }] }],
  regions: [
    { id: 'flash', label: 'Flash', base: 0, size: 32768, used: 6, readable: true },
    { id: 'sram', label: 'SRAM', base: 0x100, size: 2048, readable: false, note: 'not emulated here' },
  ],
  variables: [{ scope: 'global', name: 'counter', value: '42' }],
  tasks: [{ name: 'blink', state: 'running' }],
};

const FLASH = [0x25, 0x9a, 0x2d, 0x9a, 0xff, 0xcf, 0xff];

const makeEngine = () => ({
  getBoardMonitor: vi.fn((_id: string): BoardMonitor | null => monitor),
  readBoardMemory: vi.fn((_b: string, _r: string, _o: number, len: number) => {
    const out = new Uint8Array(len).fill(0xff);
    FLASH.forEach((b, i) => { if (i < len) out[i] = b; });
    return out;
  }),
  getComponentMonitor: vi.fn(() => []),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(engine: ReturnType<typeof makeEngine> | null, getEngineSpy = vi.fn()) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { MonitorPanel } = await import('../components/MonitorPanel');
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const getEngine = () => { getEngineSpy(); return engine; };
  await act(async () => {
    root.render(React.createElement(MonitorPanel, {
      boards: [{ id: 'b1', label: 'Board 1' }, { id: 'b2', label: 'Board 2' }],
      getEngine,
      activeBoardId: 'b1',
    }));
  });
  const wait = (ms: number) => act(async () => { await sleep(ms); });
  const click = (text: string) => act(async () => {
    const btn = [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
    expect(btn).toBeTruthy();
    btn.click();
  });
  const unmount = () => act(async () => { root.unmount(); });
  return { host, act, wait, click, unmount, getEngineSpy };
}

describe('MonitorPanel', () => {
  it('shows registers, memory dump, variables and reacts to the board selector', async () => {
    const engine = makeEngine();
    const { host, act, wait, click, unmount } = await setup(engine);
    try {
      await wait(300);
      expect(host.textContent).toContain('emulated');
      expect(host.textContent).toContain('avr8js');
      const reg = host.querySelector('.reg-row')!;
      expect(reg.textContent).toContain('SREG');
      expect(reg.textContent).toContain('0x82');

      await click('Memory');
      await wait(300);
      const row = host.querySelector('.hex-row')!;
      expect(row.querySelector('.hex-addr')!.textContent).toBe('00000000');
      expect(row.querySelector('.hex-bytes')!.textContent!.startsWith('25 9A 2D 9A FF CF FF')).toBe(true);
      expect(engine.readBoardMemory).toHaveBeenCalledWith('b1', 'flash', 0, 1024);
      expect(host.textContent).toContain('6 / 32768');

      await click('Variables');
      await wait(300);
      expect(host.querySelector('.var-row')!.textContent).toContain('counter');
      expect(host.querySelector('.task-list')!.textContent).toContain('blink');

      const select = host.querySelector('select[aria-label="Board"]') as HTMLSelectElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'b2');
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await wait(300);
      expect(engine.getBoardMonitor).toHaveBeenCalledWith('b2');
    } finally {
      await unmount();
    }
  });

  it('stops polling after unmount', async () => {
    const spy = vi.fn();
    const { wait, unmount } = await setup(makeEngine(), spy);
    await wait(600);
    expect(spy.mock.calls.length).toBeGreaterThan(1);
    await unmount();
    const after = spy.mock.calls.length;
    await sleep(600);
    expect(spy.mock.calls.length).toBe(after);
  });

  it('renders without throwing when there is no monitor or engine', async () => {
    const engine = makeEngine();
    engine.getBoardMonitor.mockReturnValue(null);
    const a = await setup(engine);
    try {
      await a.wait(300);
      expect(a.host.textContent).toContain('No firmware running on this board');
    } finally {
      await a.unmount();
    }
    const b = await setup(null);
    try {
      await b.wait(300);
      expect(b.host.textContent).toContain('No firmware running on this board');
    } finally {
      await b.unmount();
    }
  });
});
