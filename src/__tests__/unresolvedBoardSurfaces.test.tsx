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

  it('enumerates the toolbar controls by element, so a title-only control cannot slip past a label audit', async () => {
    // A label audit reads textContent, and the Wi-Fi button in the toolbar has none: its only name is a title attribute.
    // This case walks the elements instead and compares the set drawn for an unresolved board against the set drawn for
    // arduino-uno, so a control that appears or disappears without a test fails here by name. It runs at desktop width
    // and again at phone width, because the compact toolbar draws a different set of buttons.
    const key = (b: Element) => {
      const el = b as HTMLElement;
      return (el.getAttribute('title') || el.getAttribute('aria-label') || (el.textContent ?? '').trim() || el.tagName.toLowerCase());
    };
    const keysIn = (root: ParentNode, sel: string) => [...root.querySelectorAll(sel)].map(key).sort();
    const width = (w: number) => {
      Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
      window.dispatchEvent(new Event('resize'));
    };
    const mount = async (kind: string) => {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind(kind), savedAt: Date.now() }));
      window.location.hash = '';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
      const r = await renderApp();
      return { ...r, fetchSpy };
    };
    const menu = async (c: HTMLElement, label: string) => {
      const btn = [...c.querySelectorAll('.editor-chrome button')].find((b) => (b.textContent ?? '').trim() === label);
      expect(btn, `menu button ${label}`).toBeTruthy();
      await act(async () => { btn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      const k = keysIn(c, '.dropdown-menu button');
      await act(async () => { btn!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      return k;
    };
    const collect = async (kind: string, w: number, withMenu: boolean) => {
      width(w);
      const m = await mount(kind);
      try {
        return { chrome: keysIn(m.container, '.editor-chrome button'), tools: withMenu ? await menu(m.container, 'Tools') : [] };
      } finally {
        await act(async () => { m.root.unmount(); });
        m.fetchSpy.mockRestore();
        localStorage.clear();
      }
    };
    // In a set drawn for one board and not the other.
    const diff = (a: string[], b: string[]) => a.filter((k) => !b.includes(k)).sort();

    const unDesk = await collect('no-such-board', 1280, true);
    const unoDesk = await collect('arduino-uno', 1280, true);
    const unPhone = await collect('no-such-board', 420, false);
    const unoPhone = await collect('arduino-uno', 420, false);
    width(1280);

    // The expected difference, written out. A control added to one set without a line here fails the comparison, so this
    // list is the audit: every entry is a control that acts on the board and is refused when nothing defines it.
    const EXPECTED_DESKTOP_CHROME = [
      'Datasheets',
      'Flash Real Board over WebSerial USB',
      'Libraries',
      'Load firmware',
      'Virtual Wi-Fi & MQTT Gateway',
    ];
    const EXPECTED_TOOLS_MENU = [
      'ESP-IDF sdkconfig Editor...',
      'Library Manager + .ZIP / .H Upload',
      'Live Internet Datasheet Browser',
      'Upload .HEX / .UF2 / .BIN / .ELF...',
      'Wi-Fi & MQTT IoT Gateway',
    ];
    const EXPECTED_PHONE_CHROME = ['Load a firmware file (.hex)'];

    // Nothing is drawn for an unresolved board that is not drawn for a defined one.
    expect(diff(unDesk.chrome, unoDesk.chrome), 'toolbar controls drawn only for an unresolved board (desktop)').toEqual([]);
    expect(diff(unDesk.tools, unoDesk.tools), 'Tools menu entries drawn only for an unresolved board').toEqual([]);
    expect(diff(unPhone.chrome, unoPhone.chrome), 'toolbar controls drawn only for an unresolved board (phone)').toEqual([]);
    // And the exact set it loses is the set named here, so a control that starts being gated without a line fails too.
    expect(diff(unoDesk.chrome, unDesk.chrome), 'the desktop controls an unresolved board loses').toEqual(EXPECTED_DESKTOP_CHROME);
    expect(diff(unoDesk.tools, unDesk.tools), 'the Tools entries an unresolved board loses').toEqual(EXPECTED_TOOLS_MENU);
    expect(diff(unoPhone.chrome, unPhone.chrome), 'the phone controls an unresolved board loses').toEqual(EXPECTED_PHONE_CHROME);
  });

  it('puts no board on the gateway network that nothing defines', async () => {
    // The gateway listed every board in the project and handed each one an address: "b1 (no-such-board) 192.168.4.10"
    // was a network address for a board that does not exist. The list now skips them, and the header counts what it lists.
    const p = projectWithKind('arduino-uno');
    const ghost = JSON.parse(JSON.stringify(p.boards[0]));
    ghost.id = 'b2';
    ghost.boardKind = 'no-such-board';
    delete ghost.unresolvedBoardKind;
    p.boards = [p.boards[0], ghost];
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: p, savedAt: Date.now() }));
    localStorage.setItem('tcs.tour.done', '1');
    window.location.hash = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const wifi = [...container.querySelectorAll('.editor-chrome button')].find(
        (b) => b.getAttribute('title') === 'Virtual Wi-Fi & MQTT Gateway',
      );
      expect(wifi, 'the gateway opens from the toolbar for a defined board').toBeTruthy();
      await act(async () => { wifi!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await tick();
      const card = [...document.querySelectorAll('.modal-card')].find((el) =>
        (el.textContent ?? '').includes('Connected Boards'),
      ) as HTMLElement | undefined;
      expect(card, 'the gateway is open').toBeTruthy();
      const text = card!.textContent ?? '';
      expect(text, 'the undefined board is not on the network').not.toContain('no-such-board');
      expect(text, 'and the count is the boards that exist').toContain('Connected Boards (1)');
      expect(text, 'the board that exists still has its address').toContain('192.168.4.10');
      // B's mutant: with the empty-state condition forced true, the sentence is drawn beside a listed board and every other
      // case in this file still passes. This line is what fails it.
      expect(text, 'no empty-state claim beside a listed board').not.toContain('No board that exists');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });

  it('says no board is on the network when every board is undefined', async () => {
    // The gateway's empty-state sentence had no case. The modal is rendered with the same filter App applies to its boards.
    const { IotGatewayModal } = await import('../components/IotGatewayModal');
    const { getBoardDefinition } = await import('../catalog/mcuCatalog');
    const boards: any[] = [{ id: 'b1', boardKind: 'no-such-board' }];
    const shown = boards.filter((b) => !getBoardDefinition(b.boardKind, [], b.revision).unresolved);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);
    try {
      await act(async () => { root.render(React.createElement(IotGatewayModal, { boards: shown, protocolEvents: [], onClose: () => {} })); });
      const text = container.textContent ?? '';
      expect(text).toContain('Connected Boards (0)');
      expect(text).toContain('No board that exists is on this network. A board whose kind nothing defines has no address.');
      expect(text).not.toContain('192.168.4.');
      expect(text).not.toContain('no-such-board');
    } finally {
      await act(async () => { root.unmount(); });
      container.remove();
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
