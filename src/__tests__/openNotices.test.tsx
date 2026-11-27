// Opening a project shows EVERY notice from the importer, not only the first one.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { OpenNotices } from '../components/OpenNotices';
import { ONEN, ONAR } from '../services/openNoticeStrings';
import App from '../App';
import { DEMO_PROJECTS } from '../services/demoProjects';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const mount = (notices: string[], lang?: string, onClose = () => {}) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<OpenNotices notices={notices} lang={lang} onClose={onClose} />));
  return host;
};

describe('OpenNotices', () => {
  it('shows nothing when there are no notices', () => {
    expect(mount([]).textContent).toBe('');
  });
  it('lists every notice in order, with a count in the title', () => {
    const host = mount(['First notice', 'Second notice about breadboard rails', 'Third']);
    const items = [...host.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['First notice', 'Second notice about breadboard rails', 'Third']);
    expect(host.textContent).toContain('3 notices');
  });
  it('uses the singular for one notice and a close button that calls onClose', () => {
    const onClose = vi.fn();
    const host = mount(['Only one'], 'EN', onClose);
    expect(host.textContent).toContain('1 notice about this project');
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('Arabic: RTL, Arabic title, notices kept as they are', () => {
    const host = mount(['a', 'b'], 'AR');
    expect(host.querySelector('[dir="rtl"]')).not.toBeNull();
    expect(host.textContent).toContain('ملاحظتين');
    expect(host.querySelector('button')!.textContent).toBe(ONAR.close);
  });
  it('AR table has the same keys as EN, and the CSS uses tokens only', () => {
    expect(Object.keys(ONAR).sort()).toEqual(Object.keys(ONEN).sort());
    const css = readFileSync('src/index.css', 'utf8');
    const block = css.slice(css.indexOf('.open-notices {'), css.indexOf('}', css.indexOf('.open-notices {')));
    expect(block.length).toBeGreaterThan(20);
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('dialog observer lifetime', () => {
  const realMO = globalThis.MutationObserver;
  const made: { observe: number; disconnect: number }[] = [];
  const install = () => {
    globalThis.MutationObserver = class extends realMO {
      rec = { observe: 0, disconnect: 0 };
      constructor(cb: MutationCallback) { super(cb); made.push(this.rec); }
      observe(t: Node, o?: MutationObserverInit) { this.rec.observe++; super.observe(t, o); }
      disconnect() { this.rec.disconnect++; super.disconnect(); }
    } as never;
  };
  afterEach(() => { globalThis.MutationObserver = realMO; made.length = 0; });

  it('does not observe the page at all while there are no notices', () => {
    install();
    mount([]);
    expect(made.reduce((n, m) => n + m.observe, 0)).toBe(0);
  });
  it('observes while notices show, and disconnects on unmount (no survivor)', () => {
    install();
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<OpenNotices notices={['a']} onClose={() => {}} />));
    expect(made.reduce((n, m) => n + m.observe, 0)).toBe(1);
    expect(made.reduce((n, m) => n + m.disconnect, 0)).toBe(0);
    act(() => root.unmount());
    expect(made.reduce((n, m) => n + m.disconnect, 0)).toBe(1);
  });
  it('disconnects when the notices are closed (list becomes empty)', () => {
    install();
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<OpenNotices notices={['a']} onClose={() => {}} />));
    act(() => root.render(<OpenNotices notices={[]} onClose={() => {}} />));
    expect(made.reduce((n, m) => n + m.disconnect, 0)).toBe(1);
  });
});

describe('real App: notices belong to the project that produced them', () => {
  const click = (el: Element) => act(() => { (el as HTMLElement).click(); });
  const find = (sel: string, text: string) => [...document.querySelectorAll(sel)].find((e) => (e.textContent ?? '').includes(text));
  const openFile = async (project: unknown) => {
    click(find('button', 'File')!);
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File([JSON.stringify(project)], 'p.tcs', { type: 'application/json' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 50)); });
  };
  const notices = () => document.querySelector('.open-notices');
  const mountApp = async () => {
    localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    const host = document.createElement('div'); document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<App />); });
  };
  const withNotices = () => {
    const p = JSON.parse(JSON.stringify(DEMO_PROJECTS[0].project));
    p.boards[0].serialBaudRate = 0; // the importer reports this as a notice
    return p;
  };

  it('opening a file with notices shows ALL of them, opening a clean file clears them', async () => {
    await mountApp();
    const p = withNotices();
    p.wires.push({ id: 'wx', from: { nodeId: 'nope', pinId: 'GND' }, to: { nodeId: 'nope2', pinId: 'GND' }, waypoints: 'bad' });
    await openFile(p);
    expect(notices()).not.toBeNull();
    expect(notices()!.querySelectorAll('li').length).toBeGreaterThanOrEqual(2);
    await openFile(JSON.parse(JSON.stringify(DEMO_PROJECTS[0].project)));
    expect(notices()).toBeNull();
  });
  it('opening my-test-project afterwards removes them', async () => {
    await mountApp();
    await openFile(withNotices());
    expect(notices()).not.toBeNull();
    click(find('button', 'File')!);
    click(find('button', 'Open the built-in sample')!);
    expect(notices()).toBeNull();
  });
  it('starting a new analog circuit afterwards removes them', async () => {
    await mountApp();
    await openFile(withNotices());
    expect(notices()).not.toBeNull();
    click(find('button', 'File')!);
    click(find('button', 'New Pure Analog')!);
    expect(notices()).toBeNull();
  });
  it('steps aside while any dialog is open, so it never covers a dialog button, and returns when it closes', async () => {
    await mountApp();
    await openFile(withNotices());
    expect(notices()).not.toBeNull();
    click(find('button', 'File')!);
    click(find('button', 'New Workspace Wizard')!);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(document.querySelector('.modal-backdrop')).not.toBeNull();
    expect(notices()).toBeNull();
    const close = document.querySelector('.modal-backdrop .modal-header button');
    expect(close).toBeTruthy();
    click(close!);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(document.querySelector('.modal-backdrop')).toBeNull();
    expect(notices()).not.toBeNull();
  });
});
