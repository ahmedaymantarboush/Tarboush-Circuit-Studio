import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const calls: Array<{ method: string; path: string; body: any }> = [];
let handlers: Record<string, (body: any) => any> = {};
vi.mock('../services/studioBackend', () => ({
  BackendError: class extends Error {},
  backendAvailable: async () => true,
  studioCall: async (method: string, p: string, body?: unknown) => {
    calls.push({ method, path: p, body });
    const h = handlers[`${method} ${p}`];
    if (!h) throw new Error(`unexpected ${method} ${p}`);
    return h(body);
  },
}));

import { IdfBuildModal } from '../components/IdfBuildModal';
import { IdfPathSection } from '../components/ToolchainModal';
import { buildToFirmware, consentLines } from '../services/idfClient';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { mergedImage, writeImage } from './helpers/mergedFixture';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const S3 = KIND_TUPLES['esp32-s3'];
const def = getBoardDefinition('esp32-s3', [], undefined);
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const INFO = { idfPath: '/opt/esp-idf', version: 'v5.3', toolsPath: '/opt/t' };

let host: HTMLDivElement; let root: ReturnType<typeof createRoot>;
beforeEach(() => { calls.length = 0; handlers = {}; localStorage.clear(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const btn = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label)) as HTMLButtonElement | undefined;
const click = async (label: string) => { const b = btn(label); if (!b) throw new Error(`no button ${label}`); await act(async () => { b.click(); await new Promise((r) => setTimeout(r, 5)); }); };
const SESSION = { sessionId: 'S1', state: 'running', idfPath: '/opt/esp-idf', version: 'v5.3', project: 'demo' };
/** The streaming build: a session at once, then one progress slice from offset 0 that carries the end state. */
const streamBuild = (end: { state?: string; chunk?: string; error?: string | null; bin?: string | null } = {}) => {
  const chunk = end.chunk ?? '';
  handlers['POST /idf/build'] = () => SESSION;
  handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({
    state: end.state ?? 'ok',
    chunk,
    next: chunk.length,
    elapsedMs: 1000,
    error: end.error ?? null,
    bin: end.bin ?? null,
  });
};
const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); };
const mount = (props: Partial<React.ComponentProps<typeof IdfBuildModal>> = {}) => {
  const onLoad = vi.fn(); const onClose = vi.fn();
  act(() => root.render(<IdfBuildModal folder="demo" boardDef={def} onLoad={onLoad} onClose={onClose} {...props} />));
  return { onLoad, onClose };
};

describe('ESP-IDF build dialog: consent before anything runs', () => {
  it('opening the dialog calls nothing and offers no Build button yet', () => {
    mount();
    expect(calls).toEqual([]);
    expect(btn('Build')).toBeUndefined();
    expect(btn('Check ESP-IDF')).toBeDefined();
  });
  it('Check runs info (POST), then shows the path, version and project, with Cancel focused', async () => {
    handlers['POST /idf/info'] = () => INFO;
    mount();
    await click('Check ESP-IDF');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /idf/info']);
    for (const l of consentLines(INFO, 'demo')) expect(host.textContent).toContain(l);
    expect(host.textContent).toContain('Only build projects you trust');
    expect(document.activeElement).toBe(btn('Cancel'));
  });
  it('Cancel on the consent screen never builds', async () => {
    handlers['POST /idf/info'] = () => INFO;
    const { onClose } = mount();
    await click('Check ESP-IDF'); await click('Cancel');
    expect(onClose).toHaveBeenCalled();
    expect(calls.some((c) => c.path === '/idf/build')).toBe(false);
  });
  it('Build sends exactly the path and version that were shown, and loads nothing by itself', async () => {
    handlers['POST /idf/info'] = () => INFO;
    streamBuild({ chunk: 'l1\nl2', bin: 'build/app.bin' });
    const { onLoad } = mount();
    await click('Check ESP-IDF'); await click('Build'); await settle();
    const b = calls.find((c) => c.path === '/idf/build')!;
    expect(b.method).toBe('POST');
    expect(b.body).toEqual({ folder: 'demo', command: 'build', confirmed: { idfPath: '/opt/esp-idf', version: 'v5.3' }, stream: true });
    expect(calls.find((c) => c.path.startsWith('/idf/build/progress'))!.path).toBe('/idf/build/progress?session=S1&from=0');
    expect(host.textContent).toContain('Build finished');
    expect(onLoad).not.toHaveBeenCalled();
    expect(calls.some((c) => c.path === '/idf/image')).toBe(false);
  });
  it('a build error is shown and there is no way to load', async () => {
    handlers['POST /idf/info'] = () => INFO;
    handlers['POST /idf/build'] = () => { throw new Error('The build failed (exit 2).'); };
    mount();
    await click('Check ESP-IDF'); await click('Build');
    expect(host.textContent).toContain('The build failed (exit 2).');
    expect(btn('Load into board')).toBeUndefined();
  });
  it('asks again for every build: after Back, Build needs a new check', async () => {
    handlers['POST /idf/info'] = () => INFO;
    handlers['POST /idf/build'] = () => { throw new Error('x'); };
    mount();
    await click('Check ESP-IDF'); await click('Build'); await click('Back');
    expect(btn('Build')).toBeUndefined();
    await click('Check ESP-IDF');
    expect(calls.filter((c) => c.path === '/idf/info')).toHaveLength(2);
  });
  it('every call that starts or changes anything is a POST; the only reads are the build log polls', async () => {
    handlers['POST /idf/info'] = () => INFO;
    streamBuild();
    handlers['POST /idf/image'] = () => ({ fileName: 'a-merged.bin', base64: b64(mergedImage(S3)), parts: [] });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await settle(); await click('Load into board');
    const writes = calls.filter((c) => c.method === 'POST').map((c) => c.path);
    expect(writes).toEqual(['/idf/info', '/idf/build', '/idf/image']);
    const reads = calls.filter((c) => c.method === 'GET');
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((c) => c.path.startsWith('/idf/build/progress') || c.path.startsWith('/idf/build/log'))).toBe(true);
  });
});

describe('ESP-IDF build dialog: the built image feeds the upload path', () => {
  const finish = async () => { handlers['POST /idf/info'] = () => INFO; streamBuild(); await click('Check ESP-IDF'); await click('Build'); await settle(); };
  it('a good merged image is handed to onLoad as a bin firmware record, only after the click', async () => {
    handlers['POST /idf/image'] = () => ({ fileName: 'demo-esp32s3-merged.bin', base64: b64(mergedImage(S3)), parts: [] });
    const { onLoad, onClose } = mount();
    await finish();
    expect(onLoad).not.toHaveBeenCalled();
    await click('Load into board');
    expect(onLoad).toHaveBeenCalledTimes(1);
    const info = onLoad.mock.calls[0][0];
    expect(info.format).toBe('bin'); expect(info.fileName).toBe('demo-esp32s3-merged.bin'); expect(info.totalBytes).toBe(0x30000);
    expect(onClose).toHaveBeenCalled();
  });
  it('an app-only image is refused with the checker reason and nothing is loaded', async () => {
    const app = new Uint8Array(0x2000).fill(0xff); writeImage(app, 0, 9);
    handlers['POST /idf/image'] = () => ({ fileName: 'x.bin', base64: b64(app), parts: [] });
    const { onLoad } = mount();
    await finish(); await click('Load into board');
    expect(onLoad).not.toHaveBeenCalled();
    expect(host.textContent).toMatch(/Not loaded: .*app-only/);
  });
  it('a server error on the image step is shown, nothing is loaded', async () => {
    handlers['POST /idf/image'] = () => { throw new Error('No finished build found. Run Build first.'); };
    const { onLoad } = mount();
    await finish(); await click('Load into board');
    expect(onLoad).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Run Build first');
  });
  it('buildToFirmware uses the same check as the board (wrong chip id is refused)', () => {
    const r = buildToFirmware({ fileName: 'a.bin', base64: b64(mergedImage({ ...S3, chipId: 5 })), parts: [] }, def);
    expect(r.ok).toBe(false);
  });
  it('the dialog says the run follows the accuracy label and was not checked on hardware', async () => {
    handlers['POST /idf/image'] = () => ({ fileName: 'x', base64: '', parts: [] });
    mount(); await finish();
    expect(host.textContent).toMatch(/accuracy label/);
    expect(host.textContent).toMatch(/nothing here was checked on a real board/);
  });
});

describe('Toolchain settings: ESP-IDF folder is opt-in', () => {
  it('renders without calling anything, and Set is disabled until a folder is typed', () => {
    act(() => root.render(<IdfPathSection />));
    expect(calls).toEqual([]);
    expect((btn('Set and check') as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain('runs the export script');
  });
  it('Set and check posts the typed folder and shows the version', async () => {
    handlers['POST /idf/path'] = (b) => ({ idfPath: b.path, version: 'v5.3' });
    act(() => root.render(<IdfPathSection />));
    const input = host.querySelector('input') as HTMLInputElement;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '/opt/esp-idf'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await click('Set and check');
    expect(calls).toEqual([{ method: 'POST', path: '/idf/path', body: { path: '/opt/esp-idf' } }]);
    expect(host.textContent).toContain('/opt/esp-idf (v5.3)');
  });
});

describe('App wiring', () => {
  const app = fs.readFileSync(path.resolve(__dirname, '..', 'App.tsx'), 'utf8');
  it('the Build button shows only for an ESP-IDF board of a repo-linked project, and opens the dialog (no direct build call)', () => {
    expect(app).toMatch(/isEspBoard\(activeBoardDef\) && activeBoard\.languageMode === 'espidf' && projectLink\?\.type === 'repo'/);
    expect(app).toMatch(/onClick=\{\(\) => setIdfModalBoardId\(activeBoard\.id\)\}/);
    expect(app).not.toMatch(/idf\.build\(|idf\.info\(|idf\.image\(/);
  });
  it('a loaded build goes through the same handleFlashFirmware as a dropped .bin', () => {
    expect(app).toMatch(/onLoad=\{\(info\) => handleFlashFirmware\(b\.id, info\)\}/);
  });
});
