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

  it('takes no firmware dropped on it, and says nothing was loaded', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind('no-such-board'), savedAt: Date.now() }));
    window.location.hash = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const card = container.querySelector('.board-card') as HTMLElement;
      expect(card, 'the board is drawn as a card').toBeTruthy();
      // A valid Intel HEX image, so the drop parses and reaches the point where it would be written to the board: a file
      // that failed to parse would make this case pass with nothing decided.
      const bytes = new TextEncoder().encode(':0400000001020304F2\n:00000001FF\n');
      const file = new File([bytes], 'fw.hex', { type: 'application/octet-stream' });
      // jsdom's File has no arrayBuffer, and without one the drop handler throws before it decides anything - a test that
      // would then pass because nothing happened, rather than because the guard refused.
      Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.slice().buffer });
      const ev = new Event('drop', { bubbles: true, cancelable: true }) as unknown as DragEvent;
      Object.defineProperty(ev, 'dataTransfer', { value: { files: [file], items: [], types: ['Files'] } });
      await act(async () => { card.dispatchEvent(ev); });
      await tick();
      const text = document.body.textContent ?? '';
      expect(text, 'nothing was loaded onto it').not.toMatch(/Loaded fw\.hex[^]*onto/);
      expect(text, 'and the board still says it was not found').toContain('Board not found (no-such-board): nothing runs on it');
      expect(text).not.toContain('Loaded fw.hex');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });

  it('draws no control that configures a board, and a defined board keeps every one of them', async () => {
    // The mechanical rule: an unresolved board draws no control that configures a board. Each label below is a control
    // that acts on the board - firmware, language, libraries, datasheet, Wi-Fi, SDK, virtual flash, pins, arduino-cli.
    const CONFIGURING = [/Load firmware/, /Send to real board/, /^Libraries$/, /^Datasheets$/, /Build \(\.ino\)/, /Auto-Code/, /^Libs \(/, /\.HEX \/ Bin/, /Virtual FS/];
    // The selected-board bar's uploader and datasheet only render once a board is selected, so they are asserted absent
    // for the unresolved board alone; a presence check for arduino-uno would need the board clicked first.
    const SELECTED_BOARD_ONLY = [/^Datasheet$/];
    // Not in the list, and named here so the omission is a decision rather than an oversight: the canvas "Pins" button
    // lists the pins of everything drawn, and the resistor on this canvas still has two. It configures no board.
    const mount = async (kind: string) => {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind(kind), savedAt: Date.now() }));
      window.location.hash = '';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
      const r = await renderApp();
      return { ...r, fetchSpy };
    };
    const labels = (container: HTMLElement) =>
      [...container.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');

    const un = await mount('no-such-board');
    try {
      const text = document.body.textContent ?? '';
      const unLabels = labels(un.container);
      for (const re of [...CONFIGURING, ...SELECTED_BOARD_ONLY]) {
        expect(unLabels.some((l) => re.test(l)), `drawn for an unresolved board: ${re}`).toBe(false);
        expect(text, `drawn for an unresolved board: ${re}`).not.toMatch(re);
      }
    } finally {
      await act(async () => { un.root.unmount(); });
      un.fetchSpy.mockRestore();
      localStorage.clear();
    }

    const uno = await mount('arduino-uno');
    try {
      const unoLabels = labels(uno.container);
      for (const re of CONFIGURING) {
        expect(unoLabels.some((l) => re.test(l)), `missing for a defined board: ${re}`).toBe(true);
      }
    } finally {
      await act(async () => { uno.root.unmount(); });
      uno.fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });
});
