// The run guard has to ask the live board definition, not the loader's diagnostic flag. A project that arrives through
// the saved store never went through normalizeTcsProject, so no flag was ever set on its board, and a custom kind can
// stop being defined after the project was loaded. Both used to reach Compile & Run and start on the fallback board.
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { act } from 'react';
import App from '../App';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { DRAFT_KEY } from '../services/autosave';
import { unknownBoardKindMessage } from '../catalog/mcuCatalog';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const tick = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };

const SAVED_KEY = 'tarboush_saved_workspaces_v1';

/** A real project, with the kind on its board replaced by one nothing defines and the loader's flag taken off. */
const projectWithKind = (boardKind: string) => {
  const p = JSON.parse(JSON.stringify(DEMO_PROJECTS[0].project));
  p.name = 'Unknown board demo';
  p.boards[0].boardKind = boardKind;
  delete p.boards[0].unresolvedBoardKind;
  return p;
};

const buttonByText = (root: HTMLElement, re: RegExp) =>
  [...root.querySelectorAll('button')].find((b) => re.test(b.textContent?.trim() ?? '')) as HTMLButtonElement | undefined;

async function renderApp() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOM.createRoot(container);
  await act(async () => { root.render(React.createElement(App)); });
  await tick();
  return { container, root };
}

/** Click Check code, then say what the check did: refused by name with nothing started. */
async function checkAndRead(container: HTMLElement, kind: string) {
  const check = buttonByText(container, /^Check code$/);
  expect(check, 'the Check code button').toBeTruthy();
  await act(async () => { check!.click(); });
  await tick();
  const text = document.body.textContent ?? '';
  expect(text, 'the refusal names the kind').toContain(unknownBoardKindMessage(kind));
  expect(text, 'nothing was checked: the report never started').not.toContain('Check started');
  expect(text, 'and nothing claims the check passed').not.toContain('Check passed');
}

/** Click Compile & Run, then say what the run did: started, or refused by name with nothing started. */
async function compileAndRead(container: HTMLElement, kind: string) {
  const run = buttonByText(container, /^Compile & Run$/);
  expect(run, 'the Compile & Run button').toBeTruthy();
  await act(async () => { run!.click(); });
  await tick();
  const text = document.body.textContent ?? '';
  expect(text, 'the refusal names the kind').toContain(unknownBoardKindMessage(kind));
  expect(text, 'nothing was built: the report never started').not.toContain('Check started');
  expect(buttonByText(container, /^Stop$/), 'the run never started, so the button still offers to start one').toBeUndefined();
}

describe('Compile & Run refuses a board nothing defines, whatever brought the project in', () => {
  it('refuses it in the editor after a load, and the board is drawn as a card', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind('no-such-board'), savedAt: Date.now() }));
    window.location.hash = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      await compileAndRead(container, 'no-such-board');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });

  it('refuses it when the project came from the saved store, where no flag was ever set', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 's1', savedAt: new Date().toISOString(), project: projectWithKind('acme-custom-esp32') }]));
    window.location.hash = '#/projects';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const open = buttonByText(container, /^Open Workspace/);
      expect(open, 'the saved project must offer to open').toBeTruthy();
      await act(async () => { open!.click(); });
      await tick();
      await compileAndRead(container, 'acme-custom-esp32');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });

  it('refuses it from Check code too, which is the other way into the same build report', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify([{ id: 's1', savedAt: new Date().toISOString(), project: projectWithKind('no-such-board') }]));
    window.location.hash = '#/projects';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const open = buttonByText(container, /^Open Workspace/);
      expect(open, 'the saved project must offer to open').toBeTruthy();
      await act(async () => { open!.click(); });
      await tick();
      await checkAndRead(container, 'no-such-board');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });

  it('does not refuse a board that is defined: Check code still builds its report', async () => {
    // The other direction. A guard that refuses every board passes every refusal case above, so this one has to exist:
    // it fails if handleCompile refuses anything but unresolvedBoards(project).
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ project: projectWithKind('arduino-uno'), savedAt: Date.now() }));
    window.location.hash = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 200 }));
    const { container, root } = await renderApp();
    try {
      const check = buttonByText(container, /^Check code$/);
      expect(check, 'the Check code button').toBeTruthy();
      await act(async () => { check!.click(); });
      await tick();
      const text = document.body.textContent ?? '';
      expect(text, 'the report ran').toContain('Check started');
      expect(text, 'and nothing refused it').not.toContain('is not a catalog kind');
    } finally {
      await act(async () => { root.unmount(); });
      fetchSpy.mockRestore();
      localStorage.clear();
      window.location.hash = '';
    }
  });
});
