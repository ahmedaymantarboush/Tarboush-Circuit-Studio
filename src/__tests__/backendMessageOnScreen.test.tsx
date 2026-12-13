// The sentence this slice exists for is the one a person sees when the backend is not there - the standalone build's only
// path, and the build the demo opens. A table assertion says the Arabic sentence exists; it does not say the throw uses it,
// and it does not say the line it lands in lays out in the right direction. This drives both through the components.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdfBuildModal } from '../components/IdfBuildModal';
import { ArduinoBuildModal } from '../components/ArduinoBuildModal';
import { makePK } from '../services/modalStrings';
import { publishUiLang } from '../services/uiLangRuntime';
import type { BoardDefinition } from '../types/circuit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const board = { id: 'esp32-s3-devkit', kind: 'esp32-s3', revision: 1, shortName: 'Uno R3' } as unknown as BoardDefinition;

afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); publishUiLang(undefined); });

const mount = async (el: React.ReactElement) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { createRoot(host).render(el); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return host;
};

describe('the not-available sentence, on screen, in the standalone build', () => {
  it('the file: throw puts the Arabic sentence in the build dialog, and its line carries dir="auto"', async () => {
    vi.stubGlobal('location', { protocol: 'file:' });
    publishUiLang('AR'); // the App effect does this when it sets lang and dir
    const host = await mount(<IdfBuildModal folder="my-blinky" lang="AR" boardDef={board} onLoad={() => {}} onClose={() => {}} />);
    const check = [...host.querySelectorAll('button')].find((b) => /افحص/.test(b.textContent ?? ''));
    expect(check, 'the Check ESP-IDF button').toBeTruthy();
    await act(async () => { check!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(host.textContent).toContain(makePK('AR')('bkNotAvailable'));
    expect(host.textContent).not.toContain('The local studio backend');
    const line = [...host.querySelectorAll('div[dir="auto"]')].find((d) => (d.textContent ?? '').includes('الخدمة المحلية'));
    expect(line, 'the error line carries dir=auto').toBeTruthy();
  });
  it('the same throw in English keeps the English sentence', async () => {
    vi.stubGlobal('location', { protocol: 'file:' });
    // nothing published: the module reads undefined and answers in English rather than throwing, which is the documented
    // mounting-order behaviour - a first-paint caller on the synchronous file: path would see English
    const host = await mount(<IdfBuildModal folder="my-blinky" boardDef={board} onLoad={() => {}} onClose={() => {}} />);
    const check = [...host.querySelectorAll('button')].find((b) => /Check ESP-IDF/.test(b.textContent ?? ''));
    await act(async () => { check!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(host.textContent).toContain('The local studio backend is not available in this build');
  });
  it('the Arduino dialog shows the same sentence in its own error line, with dir="auto"', async () => {
    vi.stubGlobal('location', { protocol: 'file:' });
    publishUiLang('AR');
    const host = await mount(<ArduinoBuildModal boardDef={board} lang="AR" onLoad={() => {}} onClose={() => {}} />);
    const line = host.querySelector('[data-testid="arduino-error"]');
    expect(line, 'the error line').toBeTruthy();
    expect(line!.getAttribute('dir')).toBe('auto');
    expect(line!.textContent).toContain(makePK('AR')('bkNotAvailable'));
  });
});
