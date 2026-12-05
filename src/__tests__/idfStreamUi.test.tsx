// The streaming side of the ESP-IDF build panel: output that moves, an offset that never resets, an end stated in words, a real
// cancel, and a log that survives the panel being closed. jsdom, with the studio backend mocked, so nothing here runs a build.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { applyProgress, initialStream, stateLine, withFullLog } from '../services/idfStream';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const def = getBoardDefinition('esp32-s3', [], undefined);
const INFO = { idfPath: '/opt/esp-idf', version: 'v5.3', toolsPath: '/opt/t' };
const SESSION = { sessionId: 'S1', state: 'running', idfPath: '/opt/esp-idf', version: 'v5.3', project: 'demo' };

let host: HTMLDivElement; let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  calls.length = 0; handlers = {}; localStorage.clear();
  handlers['POST /idf/info'] = () => INFO;
  handlers['POST /idf/build'] = () => SESSION;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const btn = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label)) as HTMLButtonElement | undefined;
const click = async (label: string) => { const b = btn(label); if (!b) throw new Error(`no button ${label}`); await act(async () => { b.click(); await new Promise((r) => setTimeout(r, 20)); }); };
const wait = async (ms = 500) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const mount = (props: Partial<React.ComponentProps<typeof IdfBuildModal>> = {}) => {
  const onLoad = vi.fn(); const onClose = vi.fn();
  act(() => root.render(<IdfBuildModal folder="demo" boardDef={def} onLoad={onLoad} onClose={onClose} {...props} />));
  return { onLoad, onClose };
};
const log = () => (host.querySelector('[data-testid="idf-build-log"]') as HTMLElement).textContent ?? '';
const stateText = () => (host.querySelector('[data-testid="idf-build-state"]') as HTMLElement).textContent ?? '';
const progressCalls = () => calls.filter((c) => c.path.startsWith('/idf/build/progress')).map((c) => c.path);

describe('the build log streams from the first slice', () => {
  it('shows the first slice immediately, then the next one, asking from the offset it was given', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'running', chunk: 'one\n', next: 4, elapsedMs: 500 });
    handlers['GET /idf/build/progress?session=S1&from=4'] = () => ({ state: 'running', chunk: 'two\n', next: 8, elapsedMs: 900 });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(60);
    expect(log()).toContain('one');
    await wait(500);
    expect(log()).toContain('two');
    expect(progressCalls()).toEqual(['/idf/build/progress?session=S1&from=0', '/idf/build/progress?session=S1&from=4']);
  });

  it('never restarts at zero: every poll asks for the offset the last slice ended at', async () => {
    let n = 0;
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'running', chunk: 'a', next: 1, elapsedMs: 1 });
    handlers['GET /idf/build/progress?session=S1&from=1'] = () => ({ state: 'running', chunk: 'b', next: 2, elapsedMs: 2 });
    handlers['GET /idf/build/progress?session=S1&from=2'] = () => { n++; return { state: 'running', chunk: 'c', next: 3, elapsedMs: 3 }; };
    mount();
    await click('Check ESP-IDF'); await click('Build');
    await wait(1000);
    expect(n).toBeGreaterThan(0);
    expect(log()).toBe('abc');
    expect(progressCalls().filter((p) => p.endsWith('from=0'))).toHaveLength(1);
  });

  it('a slice that does not line up is repaired by one whole-log read, not by skipping it', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'running', chunk: 'start\n', next: 6, elapsedMs: 1 });
    // next jumps past what this slice carries: the middle would be lost if the client just kept appending.
    handlers['GET /idf/build/progress?session=S1&from=6'] = () => ({ state: 'running', chunk: 'tail\n', next: 40, elapsedMs: 2 });
    handlers['GET /idf/build/log?session=S1'] = () => ({ state: 'running', log: 'start\nmiddle\nmiddle\ntail\n' });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(600);
    expect(calls.some((c) => c.path === '/idf/build/log?session=S1')).toBe(true);
    expect(log()).toContain('middle');
  });

  it('the running line carries no percentage: the server gives slices, not a fraction', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'running', chunk: 'x\n', next: 2, elapsedMs: 3000 });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(60);
    expect(stateText()).toContain('Building');
    expect(stateText()).not.toContain('%');
  });
});

describe('the end of a build is stated in words', () => {
  const endWith = async (state: string, error: string | null = null) => {
    const chunk = 'cc1: error: boom\n';
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state, chunk, next: chunk.length, elapsedMs: 49_000, error });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(80);
    return stateText();
  };

  it('killed says killed, and says it is not a compiler error', async () => {
    const line = await endWith('killed', 'The build process ended without an exit code (SIGKILL).');
    expect(line.toLowerCase()).toContain('killed');
    expect(line.toLowerCase()).not.toContain('failed');
    expect(line).toContain('ran out of memory');
    expect(log()).toContain('cc1: error');
  });

  it('failed shows the failure and offers no way to load', async () => {
    const line = await endWith('failed', 'The build failed (exit 2).');
    expect(line).toContain('The build failed (exit 2).');
    expect(btn('Load into board')).toBeUndefined();
  });

  it('canceled says canceled and keeps the log readable', async () => {
    const line = await endWith('canceled', 'Build canceled.');
    expect(line).toContain('canceled');
    expect(log()).toContain('cc1: error');
  });

  it('timeout, stalled and lost each say what happened', async () => {
    expect(stateLine('timeout', 'The build timed out after 900 s and was stopped.')).toContain('timed out');
    expect(stateLine('stalled')).toContain('stopped producing output');
    expect(stateLine('lost')).toContain('disappeared');
    expect(stateLine('ok', null, 49_000)).toBe('Build finished in 49 s.');
  });

  it('a finished build offers Load into board', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'ok', chunk: 'Project build complete.\n', next: 24, elapsedMs: 49_000, bin: 'build/demo.bin' });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(80);
    expect(stateText()).toContain('Build finished');
    expect(btn('Load into board')).toBeDefined();
  });
});

describe('cancel and reopening', () => {
  it('Cancel build posts the session and the panel then says canceled', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'running', chunk: 'one\n', next: 4, elapsedMs: 100 });
    handlers['POST /idf/cancel'] = () => ({ canceled: true });
    handlers['GET /idf/build/progress?session=S1&from=4'] = () => ({ state: 'canceled', chunk: '', next: 4, elapsedMs: 200, error: 'Build canceled.' });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(60);
    await click('Cancel build');
    const c = calls.find((x) => x.path === '/idf/cancel')!;
    expect(c.method).toBe('POST');
    expect(c.body).toEqual({ session: 'S1' });
    await wait(500);
    expect(stateText()).toContain('canceled');
    expect(log()).toContain('one');
  });

  it('closing the panel does not cancel, and reopening reads that build log back', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'running', chunk: 'one\n', next: 4, elapsedMs: 100 });
    const first = mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(60);
    await click('Close');
    expect(first.onClose).toHaveBeenCalled();
    expect(calls.some((x) => x.path === '/idf/cancel')).toBe(false);
    act(() => root.unmount());
    // the build ran on and ended while the panel was closed
    handlers['GET /idf/build/log?session=S1'] = () => ({ state: 'ok', log: 'one\ntwo\nthree\n', truncated: false });
    host.remove();
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    mount();
    await wait(60);
    expect(calls.some((x) => x.path === '/idf/build/log?session=S1')).toBe(true);
    expect(log()).toContain('three');
    expect(stateText()).toContain('Build finished');
  });

  it('a reopened running build resumes from the end of the log, not from zero', async () => {
    localStorage.setItem('idf-build-session:folder:demo', 'S1');
    handlers['GET /idf/build/log?session=S1'] = () => ({ state: 'running', log: 'one\ntwo\n' });
    handlers['GET /idf/build/progress?session=S1&from=8'] = () => ({ state: 'running', chunk: 'three\n', next: 14, elapsedMs: 200 });
    mount();
    await wait(60);
    await wait(500);
    expect(progressCalls()[0]).toBe('/idf/build/progress?session=S1&from=8');
    expect(log()).toContain('three');
  });

  it('a finished build read back from its session says how long it took', async () => {
    localStorage.setItem('idf-build-session:folder:demo', 'S1');
    handlers['GET /idf/build/log?session=S1'] = () => ({ state: 'ok', log: 'done\n', startedAt: 1_000, endedAt: 52_000 });
    mount();
    await wait(80);
    expect(stateText()).toBe('Build finished in 51 s.');
  });

  it('an old session with no timestamps says it finished, not that it finished in 0 s', async () => {
    localStorage.setItem('idf-build-session:folder:demo', 'S1');
    handlers['GET /idf/build/log?session=S1'] = () => ({ state: 'ok', log: 'done\n' });
    mount();
    await wait(80);
    expect(stateText()).toBe('Build finished.');
    expect(stateText()).not.toContain('0 s');
  });

  it('a finished build can be started again without closing the panel', async () => {
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'ok', chunk: 'done\n', next: 5, elapsedMs: 1000, bin: 'build/x.bin' });
    mount();
    await click('Check ESP-IDF'); await click('Build'); await wait(60);
    expect(stateText()).toContain('Build finished');
    await click('Build again');
    expect(host.querySelector('#idf-ext-path')).toBeTruthy();
    expect(host.textContent).toContain('Check ESP-IDF');
  });
});

describe('the intro does not invite a path the server refuses', () => {
  it('the linked project is named as a Projects folder, not shown as a path to type', () => {
    mount();
    const text = host.textContent ?? '';
    expect(text).toContain("This builds demo from this app's Projects folder");
    expect(text).not.toContain('This builds demo with the ESP-IDF');
    expect(text).toContain('sits outside this app');
    expect(text).toContain('A folder inside this app');
  });

  it('a typed absolute path is what the intro says it builds', async () => {
    mount();
    const input = host.querySelector('#idf-ext-path') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, '/home/you/esp32-blink'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(host.textContent).toContain('This builds the project at /home/you/esp32-blink');
  });
});

describe('a folder outside Projects/', () => {
  it('the typed path is what the build posts, and the image step uses the same target', async () => {
    const external = '/home/you/esp32-blink';
    handlers['POST /idf/build'] = () => SESSION;
    handlers['GET /idf/build/progress?session=S1&from=0'] = () => ({ state: 'ok', chunk: 'done\n', next: 5, elapsedMs: 1000, bin: 'build/x.bin' });
    handlers['POST /idf/image'] = () => ({ fileName: 'x.bin', base64: '', parts: [] });
    mount();
    const input = host.querySelector('#idf-ext-path') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, external); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await click('Check ESP-IDF');
    expect(host.textContent).toContain(external);
    await click('Build'); await wait(80);
    const b = calls.find((c) => c.path === '/idf/build')!;
    expect(b.body).toEqual({ folderPath: external, command: 'build', confirmed: { idfPath: '/opt/esp-idf', version: 'v5.3' }, stream: true });
    await click('Load into board');
    expect(calls.find((c) => c.path === '/idf/image')!.body).toEqual({ folderPath: external });
  });
});

describe('the slice arithmetic on its own', () => {
  it('appends a slice that lines up and advances the offset', () => {
    const s = applyProgress(initialStream(), { state: 'running', chunk: 'ab', next: 2, elapsedMs: 5 });
    expect(s).toMatchObject({ text: 'ab', offset: 2, needsFullLog: false });
  });
  it('flags a gap instead of appending it', () => {
    const s = applyProgress({ ...initialStream(), offset: 2, text: 'ab' }, { state: 'running', chunk: 'zz', next: 9, elapsedMs: 5 });
    expect(s.needsFullLog).toBe(true);
  });
  it('ignores a stale slice rather than rewinding', () => {
    const s = applyProgress({ ...initialStream(), offset: 10, text: '0123456789' }, { state: 'running', chunk: 'x', next: 3, elapsedMs: 5 });
    expect(s.offset).toBe(10);
    expect(s.text).toBe('0123456789');
  });
  it('a whole-log read replaces the text and puts the offset at its end', () => {
    const s = withFullLog(initialStream(), { state: 'ok', log: 'abc' });
    expect(s).toMatchObject({ text: 'abc', offset: 3, state: 'ok' });
  });
});
