// The Arabic editor screen: the controls people use all day have no English left in them.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; localStorage.clear(); });
const everything = () => document.body.textContent + ' ' + [...document.querySelectorAll('[title],[aria-label],[placeholder]')]
  .map((e) => ['title', 'aria-label', 'placeholder'].map((a) => e.getAttribute(a) ?? '').join(' ')).join(' ');
const GONE = ['Snap', 'V-Overlay', 'Scope', 'Fit Circuit', 'Real', 'Save File', 'Code IDE', 'Virtual FS', 'SDK CLI', 'Zoom In', 'Zoom Out', 'Add Hardware Part', 'Wire Color', 'Hide Explorer', 'Show Explorer', 'New Source', 'Undo', 'Redo', 'Verify Circuit', 'Compiler Output'];
describe('Arabic editor screen', () => {
  it('has none of the named English labels (canvas bar, code tabs, file bar, dock tabs)', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1500, configurable: true });
    localStorage.setItem('tcs-guided-tour-seen-v1', '1'); localStorage.setItem('tarboush_ui_lang_v1', 'AR');
    const host = document.createElement('div'); document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<App />); });
    const t = everything();
    expect(GONE.filter((w) => t.includes(w))).toEqual([]);
  });
  it('the serial tab has no English labels either', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1500, configurable: true });
    localStorage.setItem('tcs-guided-tour-seen-v1', '1'); localStorage.setItem('tarboush_ui_lang_v1', 'AR');
    const host = document.createElement('div'); document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<App />); });
    const tab = [...document.querySelectorAll('.bottom-dock .tab-btn')][1] as HTMLElement;
    await act(async () => { tab.click(); });
    const t = everything();
    expect(['Timestamps', 'Newline', 'Both NL', 'Send UART', ' Send', ' Clear', ' Log', ' baud'].filter((w) => t.includes(w))).toEqual([]);
  });
});
