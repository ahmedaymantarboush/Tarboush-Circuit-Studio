import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraPreview } from '../components/CameraPreview';
import { hostLive } from '../services/hostLive';
import { listVideoInputs } from '../services/hostCamera';
import { hostPrefs, resetHostPrefs, rememberedDevice } from '../services/hostPrefs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const spec = { sensor: 'OV2640', pid: 0x26, ver: 0x42, pins: {} } as never;
const state = { initialized: true, width: 640, height: 480, format: 'JPEG', quality: 12, frames: 0, outstanding: 0 } as never;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
function mount(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return { host, unmount: () => act(() => root.unmount()) };
}
afterEach(() => { document.body.innerHTML = ''; resetHostPrefs(); delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop; (hostLive.list() as { partId: string; kind: 'video' | 'audio' }[]).forEach((d) => hostLive.remove(d.partId, d.kind)); });

const click = async (host: HTMLElement, re: RegExp) => { const b = [...host.querySelectorAll('button')].find((x) => re.test(x.textContent ?? ''))!; await act(async () => { b.click(); }); await flush(); };

describe('listVideoInputs', () => {
  it('returns only cameras, never microphones or speakers, and drops entries with no id (no consent yet)', async () => {
    const md = { enumerateDevices: async () => [
      { kind: 'videoinput', deviceId: 'v1', label: 'Front' }, { kind: 'audioinput', deviceId: 'a1', label: 'Mic' },
      { kind: 'audiooutput', deviceId: 'o1', label: 'Spk' }, { kind: 'videoinput', deviceId: '', label: '' },
    ] };
    expect(await listVideoInputs(md as never)).toEqual([{ id: 'v1', label: 'Front' }]);
  });
});

describe('device picker', () => {
  function setup(devices: { kind: string; deviceId: string; label: string }[]) {
    const mk = () => { const t = { kind: 'video', stop: vi.fn(), getSettings: () => ({}) }; return { t, s: { getTracks: () => [t], getVideoTracks: () => [t], getAudioTracks: () => [] } }; };
    const streams: ReturnType<typeof mk>[] = [];
    const gum = vi.fn(async () => { const x = mk(); streams.push(x); return x.s; });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum, enumerateDevices: vi.fn(async () => devices) } });
    const bridge = { request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: () => () => {} };
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridge };
    return { gum, bridge, streams };
  }
  const DEV = [{ kind: 'videoinput', deviceId: 'v1', label: 'Front cam' }, { kind: 'videoinput', deviceId: 'v2', label: 'USB cam' }];

  it('first start asks once, then lists cameras; choosing another stops the stream and asks again with that device', async () => {
    const { gum, bridge, streams } = setup(DEV);
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    expect(bridge.request).toHaveBeenCalledTimes(1);
    const sel = m.host.querySelector('select') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Front cam', 'USB cam']);
    await act(async () => { sel.value = 'v2'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
    expect(streams[0].t.stop).toHaveBeenCalled();
    expect(bridge.request).toHaveBeenCalledTimes(2);
    expect(bridge.request).toHaveBeenLastCalledWith(expect.objectContaining({ deviceId: 'v2', deviceLabel: 'USB cam', kind: 'video' }));
    expect(gum).toHaveBeenCalledTimes(2);
    expect((gum.mock.calls[1] as unknown[])[0]).toMatchObject({ video: { deviceId: { exact: 'v2' } } });
    m.unmount();
  });
  it('if the second consent is denied, the camera stays off (the old device is not kept running)', async () => {
    const { gum, bridge, streams } = setup(DEV);
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    bridge.request.mockResolvedValueOnce({ granted: false });
    const sel = m.host.querySelector('select') as HTMLSelectElement;
    await act(async () => { sel.value = 'v2'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
    expect(gum).toHaveBeenCalledTimes(1);
    expect(streams[0].t.stop).toHaveBeenCalled();
    expect(m.host.querySelector('select')).toBeNull();
    expect(m.host.textContent).toMatch(/not allowed/i);
    m.unmount();
  });
});

describe('host prefs (easy to change defaults)', () => {
  it('defaults: pause on background ON, remember device ON (user decision Nov 26)', () => {
    expect(hostPrefs.pauseOnBackground).toBe(true);
    expect(hostPrefs.rememberDevicePerProject).toBe(true);
  });
  it('with pauseOnBackground off, hiding the page does not stop the camera', async () => {
    hostPrefs.pauseOnBackground = false;
    const track = { kind: 'video', stop: vi.fn(), getSettings: () => ({}) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => stream), enumerateDevices: vi.fn(async () => []) } });
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(track.stop).not.toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    m.unmount();
  });
  it('a saved device is used on the next start; consent is still asked', async () => {
    expect(rememberedDevice.get('b1')).toBeUndefined();
    const devices = [{ kind: 'videoinput', deviceId: 'v2', label: 'USB cam' }];
    const mk = () => { const t = { kind: 'video', stop: vi.fn(), getSettings: () => ({}) }; return { getTracks: () => [t], getVideoTracks: () => [t], getAudioTracks: () => [] }; };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => mk()), enumerateDevices: vi.fn(async () => devices) } });
    const bridge = { request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: () => () => {} };
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridge };
    rememberedDevice.set('b1', { id: 'v2', label: 'USB cam' });
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    expect(bridge.request).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'v2' }));
    m.unmount();
  });
  const bridgeOk = () => ({ request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: () => () => {} });
  const mkStream = () => { const t = { kind: 'video', stop: vi.fn(), getSettings: () => ({}) }; return { getTracks: () => [t], getVideoTracks: () => [t], getAudioTracks: () => [] }; };
  it('choosing a camera saves it for the project', async () => {
    const devices = [{ kind: 'videoinput', deviceId: 'v1', label: 'Front' }, { kind: 'videoinput', deviceId: 'v2', label: 'USB cam' }];
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => mkStream()), enumerateDevices: vi.fn(async () => devices) } });
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridgeOk() };
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    const sel = m.host.querySelector('select[aria-label="Camera"]') as HTMLSelectElement;
    await act(async () => { sel.value = 'v2'; sel.dispatchEvent(new Event('change', { bubbles: true })); }); await flush();
    expect(rememberedDevice.get('b1')).toEqual({ id: 'v2', label: 'USB cam' });
    m.unmount();
  });
  it('a saved camera that is not connected is NOT replaced silently: nothing starts, the user is asked to choose again', async () => {
    rememberedDevice.set('b1', { id: 'gone', label: 'USB cam' });
    const gum = vi.fn(async () => mkStream()); const bridge = bridgeOk();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum, enumerateDevices: vi.fn(async () => [{ kind: 'videoinput', deviceId: 'v1', label: 'Front' }]) } });
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridge };
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    expect(gum).not.toHaveBeenCalled(); expect(bridge.request).not.toHaveBeenCalled();
    expect(m.host.textContent).toContain('Your saved camera "USB cam" is not connected. Choose a camera again.');
    await click(m.host, /Choose a camera/i);   // the user chooses again: consent is asked for the default device
    expect(bridge.request).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'default' }));
    m.unmount();
  });
  it('a saved camera the browser rejects as absent (no device list before permission) also asks again', async () => {
    rememberedDevice.set('b1', { id: 'gone', label: 'USB cam' });
    const gum = vi.fn(async () => { throw Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }); });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum, enumerateDevices: vi.fn(async () => []) } });
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridgeOk() };
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await click(m.host, /Use my camera/i);
    expect(m.host.textContent).toContain('is not connected. Choose a camera again.');
    expect([...m.host.querySelectorAll('button')].some((b) => /Choose a camera/.test(b.textContent ?? ''))).toBe(true);
    m.unmount();
  });
});
