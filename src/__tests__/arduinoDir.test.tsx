// The Toolchain and Cores pairs used to be forced dir="ltr" to stop bidi flipping the label and the value. That is right for
// English chrome and wrong for Arabic, where it would force LTR on an Arabic label. This pins the pair in both directions:
// with English chrome both wrappers carry dir="ltr"; with Arabic or MSA chrome neither carries a dir attribute at all.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/studioBackend', () => ({
  BackendError: class extends Error {},
  backendAvailable: async () => true,
  studioCall: async (method: string, p: string) => {
    if (method === 'GET' && p === '/arduino/info') {
      return { found: true, version: 'arduino-cli 1.0.4', cores: [{ id: 'arduino:avr' }], message: null };
    }
    if (method === 'GET' && p === '/arduino/boards') return { boards: [{ fqbn: 'arduino:avr:uno', name: 'Arduino Uno' }] };
    throw new Error(`unexpected ${method} ${p}`);
  },
}));

import { ArduinoBuildModal } from '../components/ArduinoBuildModal';
import type { BoardDefinition } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const board = { id: 'uno-1', kind: 'arduino-uno', revision: 1, shortName: 'Uno' } as unknown as BoardDefinition;

const mount = async (lang?: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => {
    createRoot(host).render(<ArduinoBuildModal boardDef={board} lang={lang} onLoad={() => {}} onClose={() => {}} />);
  });
  // the info arrives from an awaited call, so give the effect its turn
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return host;
};

// the two pairs are the spans that hold a label and its value
const pairs = (host: HTMLElement) =>
  [...host.querySelectorAll('span')].filter((s) => /Toolchain|Cores|سلسلة الأدوات|النوى/.test(s.textContent ?? '') && s.querySelector('span'));

describe('the Toolchain and Cores pairs carry dir=ltr in English and no dir in Arabic', () => {
  it('English chrome: both pairs are dir="ltr", and the toolchain version is shown', async () => {
    const host = await mount();
    const found = pairs(host);
    expect(found.length).toBe(2);
    for (const s of found) expect(s.getAttribute('dir')).toBe('ltr');
    expect(host.textContent).toContain('arduino-cli 1.0.4');
  });
  it('Arabic chrome: neither pair carries a dir attribute', async () => {
    const host = await mount('AR');
    const found = pairs(host);
    expect(found.length).toBe(2);
    for (const s of found) expect(s.getAttribute('dir')).toBeNull();
  });
  it('MSA chrome: neither pair carries a dir attribute', async () => {
    const host = await mount('MSA');
    const found = pairs(host);
    expect(found.length).toBe(2);
    for (const s of found) expect(s.getAttribute('dir')).toBeNull();
  });
});
