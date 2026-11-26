import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { TEN, TAR, makeTT, describeError } from '../services/toastStrings';
import App from '../App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

describe('toast strings', () => {
  it('AR has the same keys and the same {n} slots as EN, and is written in Arabic', () => {
    expect(Object.keys(TAR).sort()).toEqual(Object.keys(TEN).sort());
    for (const k of Object.keys(TEN) as (keyof typeof TEN)[]) {
      const slots = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
      expect(slots(TAR[k]), k).toBe(slots(TEN[k]));
      expect(/[\u0600-\u06FF]/.test(TAR[k]), k).toBe(true);
    }
  });
  it('fills slots, and isolates names in Arabic so they stay left-to-right', () => {
    expect(makeTT('EN')('flashed', 'a.hex', 12, 'esp1')).toBe('Loaded a.hex (12 bytes) onto esp1.');
    expect(makeTT('AR')('addedFile', 'main.c', 'esp1')).toBe('اتضاف \u2068main.c\u2069 إلى \u2068esp1\u2069.');
  });
  it('broken JSON and known errors get table sentences; unknown raw text goes to the console, never the toast', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const lang of ['EN', 'AR']) {
      const tt = makeTT(lang);
      expect(describeError(new SyntaxError('Unexpected token } in JSON'), tt)).toBe(tt('notJson'));
      expect(describeError(new DOMException('x', 'QuotaExceededError'), tt)).toBe(tt('errQuota'));
      expect(describeError(new DOMException('x', 'NotAllowedError'), tt)).toBe(tt('errPermission'));
      expect(describeError(new DOMException('x', 'AbortError'), tt)).toBe(tt('errAbort'));
      expect(describeError(new Error('EACCES: secret raw disk text'), tt)).toBe(tt('errGeneric'));
      expect(describeError('odd raw', tt)).toBe(tt('errGeneric'));
    }
    expect(describeError(new Error('EACCES: secret raw disk text'), makeTT('AR'))).not.toMatch(/EACCES/);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it('a missing slot value never prints "undefined"', () => {
    expect(makeTT('EN')('opened')).not.toMatch(/undefined/);
    expect(makeTT('AR')('opened')).not.toMatch(/undefined|\u2068\u2069/);
  });
  it('App shows no raw English literals in its toasts: every showToast takes a table message', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    const calls = [...app.matchAll(/showToast\(([^\n]*)\)/g)].map((m) => m[1]);
    const literal = calls.filter((c) => /^['"`]/.test(c.trim()));
    expect(literal).toEqual([]);
  });
});

describe('real App toasts', () => {
  const click = (el: Element) => act(() => { (el as HTMLElement).click(); });
  const importFile = async (text: string) => {
    click([...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('File') || (b.textContent ?? '').includes('ملف'))!);
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([text], 'p.tcs')], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 50)); });
  };
  const mountApp = async () => {
    localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    const host = document.createElement('div'); document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<App />); });
  };
  it('an unreadable .tcs file says so in plain words', async () => {
    await mountApp();
    await importFile('{ not json');
    expect(document.querySelector('.banner-toast')?.textContent).toContain(TEN.invalidTcs);
  });
  it('in Arabic the same toast is Arabic', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1500, configurable: true });
    await mountApp();
    const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'AR')) as HTMLSelectElement;
    await act(async () => { sel.value = 'AR'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await importFile('{ not json');
    expect(document.querySelector('.banner-toast')?.textContent).toContain(TAR.invalidTcs);
  });
});

import { sayNotice, makeTT as _mk } from '../services/toastStrings';
describe('real App: raw storage errors never reach the toast in Arabic', () => {
  it('autosave failure in AR shows the table sentence, not the English service text', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1500, configurable: true });
    localStorage.setItem('tcs-guided-tour-seen-v1', '1');
    const host = document.createElement('div'); document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<App />); });
    const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'AR')) as HTMLSelectElement;
    await act(async () => { sel.value = 'AR'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) { if (k.startsWith('tarboush_')) throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); };
    try {
      click2([...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('File') || (b.textContent ?? '').includes('ملف'))!);
      const input = document.querySelector('input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: [new File([JSON.stringify({ name: 'zz', boards: [], components: [], wires: [] })], 'p.tcs')], configurable: true });
      await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 1500)); });
    } finally { Storage.prototype.setItem = orig; }
    const all = [...document.querySelectorAll('.banner-toast')].map((e) => e.textContent ?? '').join('|');
    expect(all).toContain(TAR.autosaveFail);
    expect(all).not.toMatch(/browser storage|could not be saved/i);
  });
});
const click2 = (el: Element) => act(() => { (el as HTMLElement).click(); });

describe('caller notices are keys, so App can say them in either language', () => {
  it('open-project notices and switch-module notice render in EN and AR with no leftover English', () => {
    const en = _mk('EN'); const ar = _mk('AR');
    for (const n of [{ key: 'importedFiles', args: [3, 'demo'] }, { key: 'clonedOpened', args: ['demo'] }, { key: 'folderOpened' }, { key: 'folderOpenedNotes', args: [2] }, { key: 'switchedDropped', args: ['Bar', 2, 'A1'] }] as const) {
      const e = sayNotice(en, { ...n, args: n.args ? [...n.args] : undefined });
      expect(e).not.toMatch(/\{\d\}/);
      for (const a of n.args ?? []) expect(e).toContain(String(a));
      const a = sayNotice(ar, { ...n, args: n.args ? [...n.args] : undefined });
      expect(a).toMatch(/[\u0600-\u06FF]/); expect(a).not.toMatch(/\{\d\}/);
    }
  });
  it('modal, folder hook and App no longer hand over English sentences', async () => {
    const fs = await import('node:fs');
    const modal = fs.readFileSync('src/components/OpenProjectModal.tsx', 'utf8');
    const hook = fs.readFileSync('src/hooks/useFolderWorkspace.ts', 'utf8');
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    expect(modal).not.toMatch(/onOpen\([^\n]*`(Opened|Imported|Cloned)/);
    expect(hook).not.toMatch(/diagnostics\.join/);
    expect(app).not.toMatch(/showToast\(res\.message\)/);
  });
});

import { TAR as _TAR } from '../services/toastStrings';
describe('Arabic toasts keep Latin tokens whole in RTL', () => {
  it('every file-name token like .tcs or project.tcs sits inside a left-to-right isolate', () => {
    for (const [k, v] of Object.entries(_TAR)) {
      const bare = v.replace(/\u2066[^\u2069]*\u2069/g, '');
      expect(bare, k).not.toMatch(/\.tcs/);
    }
  });
});

describe('open-project dialog texts follow the language and carry their values', () => {
  it('each dialog message shows its name or count in EN and AR', () => {
    for (const lang of ['EN', 'AR']) {
      const tt = makeTT(lang);
      for (const [k, a] of [['savedTcsTo', 'my folder'], ['committedPushed', 'proj1'], ['nothingNewPushed', 'proj1'], ['pulledRepo', 'proj1'], ['badJsonAt', 'a/b.tcs'], ['clonedNoTcs', 'proj1']] as const) {
        expect(tt(k, a), `${lang} ${k}`).toContain(a);
      }
      expect(tt('switchedDroppedOne', 'Bar', 'AD0')).toMatch(/AD0/);
      expect(tt('switchedDropped', 'Bar', 3, 'AD0, XDA')).toContain('3');
    }
    expect(makeTT('AR')('pulledRepo', 'p')).toMatch(/[\u0600-\u06FF]/);
  });
  it('the dialog has no English sentence left in onToast or setError', () => {
    const src = readFileSync('src/components/OpenProjectModal.tsx', 'utf8');
    expect(src).not.toMatch(/onToast\(\s*[`'"]/);
    expect(src).not.toMatch(/setError\(\s*[`'"][^`'"]/);
    expect(src).not.toMatch(/c\.committed \? `/);
  });
});
