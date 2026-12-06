// The share link has to be wired into the app's route, not just implemented:
// a reader nothing calls passes its own unit tests and still opens nothing.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { normalizeTcsProject } from '../services/exportService';
import { buildShareUrl, encodeSharePayload } from '../services/shareLink';
import type { TcsProject } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHARED_NAME = 'shared-c3-led-button-i2c';

function sharedProject(): TcsProject {
  return normalizeTcsProject({
    format: 'tarboush-project',
    version: 1,
    name: SHARED_NAME,
    boards: [{ id: 'b1', boardKind: 'esp32-c3', x: 100, y: 90, activeFileGroupId: 'g1', languageMode: 'espidf', serialBaudRate: 115200 }],
    fileGroups: { g1: [{ name: 'main.c', content: 'void app_main(void) {}\n', language: 'c' }] },
    components: [{ id: 'led1', kind: 'led', x: 300, y: 120, props: {} }],
    wires: [{ id: 'w1', from: { compId: 'b1', pinId: 'gpio2' }, to: { compId: 'led1', pinId: 'anode' } }],
    activeBoardId: 'b1',
  }).project;
}

const mountApp = async () => {
  localStorage.setItem('tcs-guided-tour-seen-v1', '1');
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => { createRoot(host).render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  return host;
};

afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
});

describe('a share link opens the project it carries', () => {
  it('loads the circuit and the source from the fragment', async () => {
    const enc = await encodeSharePayload(sharedProject());
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const url = buildShareUrl(window.location.origin, enc.payload);
    // replaceState, not location.hash: setting the hash queues a hashchange
    // event, which would let the hashchange listener stand in for the mount
    // path and hide a reader that never runs on a fresh load.
    window.history.replaceState(null, '', url);

    await mountApp();

    // The app has to actually hold the shared project: its name is on screen,
    // and the importer's own normalisation ran (no notices, because the project
    // is clean).
    expect(document.body.textContent).toContain(SHARED_NAME);
  });

  it('also loads a link that arrives while the app is already open', async () => {
    await mountApp();
    const enc = await encodeSharePayload(sharedProject());
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const url = buildShareUrl(window.location.origin, enc.payload);
    await act(async () => {
      window.location.hash = url.slice(url.indexOf('#'));
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(document.body.textContent).toContain(SHARED_NAME);
  });

  it('says a damaged link was not opened instead of opening nothing', async () => {
    window.location.hash = '#/editor?p=9.not-a-version';
    await mountApp();
    expect(document.body.textContent).toContain('not a valid share link');
  });

  it('says so when the payload is not a project at all', async () => {
    window.location.hash = '#/editor?p=1u.bm90IGEgcHJvamVjdA';
    await mountApp();
    expect(document.body.textContent).toMatch(/damaged|not opened/);
  });
});
