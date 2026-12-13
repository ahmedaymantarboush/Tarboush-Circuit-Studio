// pollNote carries two different things: our own localised sentence when a poll blips, and - before this change - whatever a
// failing idf.cancel threw, which is a backend message in the server's language. They shared one bare div with no direction
// of its own, so a backend sentence landed in an Arabic dialog with no bidi handling at all. They are two lines now, and this
// drives the second one.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers: Record<string, (body: any) => any> = {};
vi.mock('../services/studioBackend', () => ({
  BackendError: class extends Error {},
  backendAvailable: async () => true,
  studioCall: async (method: string, path: string) => {
    const h = handlers[`${method} ${path.split('?')[0]}`];
    if (!h) throw new Error('The local studio backend is not reachable.');
    return h(undefined);
  },
}));

import { IdfBuildModal } from '../components/IdfBuildModal';
import { publishUiLang } from '../services/uiLangRuntime';
import type { BoardDefinition } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const board = { id: 'esp32-s3-devkit', kind: 'esp32-s3', revision: 1 } as unknown as BoardDefinition;

beforeEach(() => {
  for (const k of Object.keys(handlers)) delete handlers[k];
  handlers['GET /idf/build/log'] = () => ({ state: 'unknown', log: '' });
  handlers['POST /idf/info'] = () => ({ idfPath: '/opt/esp/idf', version: 'v5.2.1' });
  handlers['POST /idf/build'] = () => ({ sessionId: 's1' });
  handlers['GET /idf/build/progress'] = () => ({ next: 0, text: '', state: 'running' });
  publishUiLang('AR');
});
afterEach(() => { document.body.innerHTML = ''; publishUiLang(undefined); });

describe('a failing cancel prints on an error line, not on the localised note', () => {
  it('the thrown message lands on a dir="auto" line', async () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<IdfBuildModal folder="my-blinky" lang="AR" boardDef={board} onLoad={() => {}} onClose={() => {}} />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const byText = (re: RegExp) => [...host.querySelectorAll('button')].find((b) => re.test(b.textContent ?? ''));
    await act(async () => { byText(/افحص/)!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await act(async () => { byText(/^ابني$/)!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    const cancel = byText(/ألغي البناء/);
    expect(cancel, 'the cancel button while a build runs').toBeTruthy();
    // no POST /idf/cancel handler: the call throws, which is the backend sentence
    await act(async () => { cancel!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const line = [...host.querySelectorAll('div[dir="auto"]')].find((d) => (d.textContent ?? '').includes('not reachable'));
    expect(line, 'the cancel failure lands on a dir=auto line').toBeTruthy();
  });
});
