// The card was fixed and the surfaces around it still presented an unresolved board as a real Arduino: a language chip in
// the toolbar, the file tab and the toolchain header, "Ready (kind · ARDUINO)" in the status bar, a language dropdown, and
// a flash percentage computed by dividing by a capacity of zero. Each case here fails if its gate is removed.
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { act } from 'react';
import App from '../App';
import { DRAFT_KEY } from '../services/autosave';
import { ESTIMATED_BYTES, flashPercent } from '../components/flashEstimate';
import { DEMO_PROJECTS } from '../services/demoProjects';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const tick = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };

const projectWithKind = (boardKind: string) => {
  const p = JSON.parse(JSON.stringify(DEMO_PROJECTS[0].project));
  p.name = 'Unknown board demo';
  p.boards[0].boardKind = boardKind;
  p.boards[0].languageMode = 'arduino';
  delete p.boards[0].unresolvedBoardKind;
  return p;
};

async function renderApp() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  await act(async () => { root.render(React.createElement(App)); });
  await tick();
  return { container, root };
}

describe('a board with no flash capacity has no flash percentage', () => {
  it('a capacity of zero answers null, not a percentage of a division by zero', () => {
    // The defect printed 99% here: the old expression was Math.min(99, Math.max(1, Math.round(bytes / (0 * 1024) * 100))).
    expect(flashPercent(ESTIMATED_BYTES(0), 0)).toBeNull();
    expect(flashPercent(1240, 0)).toBeNull();
    expect(flashPercent(0, 0)).toBeNull();
  });
  it('a real capacity still gets its percentage, so the null is not just "no percentage anywhere"', () => {
    expect(flashPercent(1240, 32)).toBe(4);
    expect(flashPercent(32768, 32)).toBe(99); // capped
    expect(flashPercent(1, 32)).toBe(1); // floored
  });
});

describe('the surfaces around an unresolved board', () => {
  it('claim no language and no family, and print no flash percentage', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind('no-such-board'), savedAt: Date.now() }));
    window.location.hash = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const text = document.body.textContent ?? '';
      // Toolbar chip, file tab, toolchain header and the language dropdown's options all said ARDUINO.
      expect(text, 'no surface claims a language for a board nothing defines').not.toContain('ARDUINO');
      expect(text, 'the status bar says the board is not found').toContain('Board not found (no-such-board): nothing runs on it');
      expect(text, 'the footer says the estimate cannot be computed').toContain('Flash est: cannot be computed');
      expect(text, 'and prints no percentage at all').not.toMatch(/\(\d+%\)/);
      // The toolbar chip carries the kind and nothing after it.
      const pill = container.querySelector('.board-dock-pill') as HTMLElement;
      expect(pill, 'the board dock pill').toBeTruthy();
      expect(pill.textContent?.trim()).toBe('no-such-board');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });

  it('a real board keeps its language and its percentage', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind('arduino-uno'), savedAt: Date.now() }));
    window.location.hash = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const text = document.body.textContent ?? '';
      expect(text, 'the language is still claimed for a board that has one').toContain('ARDUINO');
      expect(text, 'and its percentage is still printed').toMatch(/\(\d+%\)/);
      expect(text).not.toContain('Board not found');
      const pill = container.querySelector('.board-dock-pill') as HTMLElement;
      expect(pill.textContent?.trim()).toBe('Uno R3ARDUINO');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });
});
