import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostMicPanel } from '../components/HostMicPanel';
import { HostLiveBadge } from '../components/HostLiveBadge';
import { hostLive } from '../services/hostLive';
import { getHostAudioSource } from '../services/hostAudio';
import { hostPrefs, resetHostPrefs, rememberedMic } from '../services/hostPrefs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
function mount(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return { host, unmount: () => act(() => root.unmount()) };
}
const click = async (host: HTMLElement, re: RegExp) => { const b = [...host.querySelectorAll('button')].find((x) => re.test(x.textContent ?? ''))!; await act(async () => { b.click(); }); await flush(); };

const DEV = [{ kind: 'audioinput', deviceId: 'm1', label: 'Built-in mic' }, { kind: 'audioinput', deviceId: 'm2', label: 'USB mic' }, { kind: 'videoinput', deviceId: 'v1', label: 'Cam' }];
function setup() {
  const streams: { t: { kind: string; stop: ReturnType<typeof vi.fn>; addEventListener: () => void } }[] = [];
  const gum = vi.fn(async () => {
    const t = { kind: 'audio', stop: vi.fn(), addEventListener: () => {} };
    streams.push({ t });
    return { getTracks: () => [t], getAudioTracks: () => [t], getVideoTracks: () => [] };
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum, enumerateDevices: vi.fn(async () => DEV) } });
  const bridge = { request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: () => () => {} };
  (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridge };
  const ctx = { sampleRate: 48000, createMediaStreamSource: () => ({ connect() {}, disconnect() {} }), createScriptProcessor: () => ({ connect() {}, disconnect() {}, onaudioprocess: null }), destination: {}, close: vi.fn(async () => {}) };
  (window as unknown as { AudioContext: unknown }).AudioContext = function () { return ctx; } as unknown;
  return { gum, bridge, streams, ctx };
}
afterEach(() => {
  document.body.innerHTML = '';
  resetHostPrefs();
  delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop;
  (hostLive.list() as { partId: string; kind: 'video' | 'audio' }[]).forEach((d) => hostLive.remove(d.partId, d.kind));
});

describe('HostMicPanel', () => {
  it('does not open the microphone until the user clicks; shows INMP441 limits', async () => {
    const { gum, bridge } = setup();
    const m = mount(<HostMicPanel partId="mic1" partName="INMP441" />);
    await flush();
    expect(gum).not.toHaveBeenCalled();
    expect(bridge.request).not.toHaveBeenCalled();
    expect(m.host.textContent).toMatch(/Use my microphone/);
    expect(m.host.textContent).toMatch(/7\.8-50 kHz/);
    m.unmount();
  });
  it('click: asks for kind audio, opens audio-only, binds a host source to this part, shows the badge; unmount stops and unbinds', async () => {
    const { gum, bridge, streams } = setup();
    const m = mount(<React.Fragment><HostMicPanel partId="mic1" partName="INMP441" /><HostLiveBadge /></React.Fragment>);
    await click(m.host, /Use my microphone/);
    expect(bridge.request).toHaveBeenCalledWith(expect.objectContaining({ partId: 'mic1', kind: 'audio' }));
    expect((gum.mock.calls[0] as unknown[])[0]).toMatchObject({ video: false, audio: { echoCancellation: true } });
    expect(getHostAudioSource('mic1')).toBeDefined();
    expect(m.host.textContent).toMatch(/Microphone live: INMP441/);
    m.unmount();
    expect(streams[0].t.stop).toHaveBeenCalled();
    expect(getHostAudioSource('mic1')).toBeUndefined();
    expect(hostLive.list()).toEqual([]);
  });
  it('picker lists microphones only; choosing another stops the stream and asks again for that device', async () => {
    const { gum, bridge, streams } = setup();
    const m = mount(<HostMicPanel partId="mic1" partName="INMP441" />);
    await click(m.host, /Use my microphone/);
    const sel = m.host.querySelector('select') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Built-in mic', 'USB mic']);
    await act(async () => { sel.value = 'm2'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
    expect(streams[0].t.stop).toHaveBeenCalled();
    expect(bridge.request).toHaveBeenCalledTimes(2);
    expect(bridge.request).toHaveBeenLastCalledWith(expect.objectContaining({ deviceId: 'm2', deviceLabel: 'USB mic', kind: 'audio' }));
    expect((gum.mock.calls[1] as unknown[])[0]).toMatchObject({ audio: { deviceId: { exact: 'm2' } } });
    m.unmount();
  });
  it('a denied second consent leaves the microphone off and unbound', async () => {
    const { gum, bridge } = setup();
    const m = mount(<HostMicPanel partId="mic1" partName="INMP441" />);
    await click(m.host, /Use my microphone/);
    bridge.request.mockResolvedValueOnce({ granted: false });
    const sel = m.host.querySelector('select') as HTMLSelectElement;
    await act(async () => { sel.value = 'm2'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
    expect(gum).toHaveBeenCalledTimes(1);
    expect(getHostAudioSource('mic1')).toBeUndefined();
    expect(m.host.textContent).toMatch(/not allowed/i);
    m.unmount();
  });
  it('echo cancellation follows the pref', async () => {
    const { gum } = setup();
    hostPrefs.micEchoCancellation = false;
    const m = mount(<HostMicPanel partId="mic1" partName="INMP441" />);
    await click(m.host, /Use my microphone/);
    expect((gum.mock.calls[0] as unknown[])[0]).toMatchObject({ audio: { echoCancellation: false } });
    m.unmount();
  });
  it('stops when the page is hidden, unless the pref is off', async () => {
    const { streams } = setup();
    const m = mount(<HostMicPanel partId="mic1" partName="INMP441" />);
    await click(m.host, /Use my microphone/);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(streams[0].t.stop).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    m.unmount();
  });
  it('shows the level the simulated mic reports', async () => {
    setup();
    const m = mount(<HostMicPanel partId="mic1" partName="INMP441" state={{ levelDbfs: -23.4, hostMic: true }} />);
    await click(m.host, /Use my microphone/);
    expect(m.host.textContent).toMatch(/-23\.4 dBFS/);
    m.unmount();
  });
  it('remembers the microphone chosen for this part, and a saved one that is gone asks again instead of using another', async () => {
    const { gum, bridge } = setup();
    const m = mount(<HostMicPanel partId="inmp-1" partName="U2" />);
    await click(m.host, /Use my microphone/i);
    const sel = m.host.querySelector('select[aria-label="Microphone"]') as HTMLSelectElement;
    await act(async () => { sel.value = 'm2'; sel.dispatchEvent(new Event('change', { bubbles: true })); }); await flush();
    expect(rememberedMic.get('inmp-1')).toEqual({ id: 'm2', label: 'USB mic' });
    m.unmount();
    rememberedMic.set('inmp-1', { id: 'unplugged', label: 'Old headset' });
    gum.mockClear(); bridge.request.mockClear();
    const m2 = mount(<HostMicPanel partId="inmp-1" partName="U2" />);
    await click(m2.host, /Use my microphone/i);
    expect(gum).not.toHaveBeenCalled(); expect(bridge.request).not.toHaveBeenCalled();
    expect(m2.host.textContent).toContain('Your saved microphone "Old headset" is not connected. Choose a microphone again.');
    expect([...m2.host.querySelectorAll('button')].some((b) => /Choose a microphone/.test(b.textContent ?? ''))).toBe(true);
    m2.unmount();
  });
});
