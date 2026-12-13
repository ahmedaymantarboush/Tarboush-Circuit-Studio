// The poll note prints right under the status line and it appears exactly when the connection to the build blips, which is
// the moment the dialog has to hold up. B put the English literal back and nothing failed, so this case exists to fail if
// anyone does that again: the build starts, the next poll throws, and the sentence on screen has to be the Arabic one.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers: Record<string, (body: any) => any> = {};
vi.mock('../services/studioBackend', () => ({
  BackendError: class extends Error {},
  backendAvailable: async () => true,
  studioCall: async (method: string, p: string, body?: unknown) => {
    const h = handlers[`${method} ${p.split('?')[0]}`];
    if (!h) throw new Error(`unexpected ${method} ${p}`);
    return h(body);
  },
}));

import { IdfBuildModal } from '../components/IdfBuildModal';
import { makePK } from '../services/modalStrings';
import type { BoardDefinition } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const board = { id: 'esp32-s3-devkit', kind: 'esp32-s3', revision: 1 } as unknown as BoardDefinition;

beforeEach(() => {
  for (const k of Object.keys(handlers)) delete handlers[k];
  // the panel reads the remembered session for this folder first; there is none
  handlers['GET /idf/build/log'] = () => ({ state: 'unknown', log: '' });
  handlers['POST /idf/info'] = () => ({ idfPath: '/opt/esp/idf', version: 'v5.2.1' });
  handlers['POST /idf/build'] = () => ({ sessionId: 's1' });
  // and the progress poll is left out on purpose: the next tick throws, which is the dropped connection
});
afterEach(() => { document.body.innerHTML = ''; });

const click = async (host: HTMLElement, re: RegExp) => {
  const b = [...host.querySelectorAll('button')].find((x) => re.test(x.textContent ?? ''));
  expect(b, `button ${re}`).toBeTruthy();
  await act(async () => { b!.click(); });
};

const mount = async (lang?: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => {
    createRoot(host).render(<IdfBuildModal folder="my-blinky" lang={lang} boardDef={board} onLoad={() => {}} onClose={() => {}} />);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return host;
};

describe('the poll note follows the language', () => {
  it('Arabic: a dropped poll shows the Arabic sentence, not the English one', async () => {
    const host = await mount('AR');
    await click(host, /افحص/);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await click(host, /^ابني$/);
    // POLL_MS is 400, so one tick is enough for the throw to land
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    expect(host.textContent).toContain(makePK('AR')('bldPollLost'));
    expect(host.textContent).not.toContain('Still trying.');
  });
  it('English: the same drop shows the English sentence, unchanged from before localisation', async () => {
    const host = await mount();
    await click(host, /Check ESP-IDF/);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await click(host, /^Build$/);
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    expect(host.textContent).toContain('Lost contact with the build for a moment. Still trying.');
  });
});
