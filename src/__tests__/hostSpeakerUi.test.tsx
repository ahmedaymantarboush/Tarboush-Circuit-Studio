import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostSpeakerPanel } from '../components/HostSpeakerPanel';
import { HostLiveBadge } from '../components/HostLiveBadge';
import { hostLive } from '../services/hostLive';
import { getHostSpeakerSink } from '../services/hostSpeaker';
import { hostPrefs, resetHostPrefs, rememberedSpeaker } from '../services/hostPrefs';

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

function setup() {
  const ctxs: { close: ReturnType<typeof vi.fn>; setSinkId: ReturnType<typeof vi.fn> }[] = [];
  (window as unknown as { AudioContext: unknown }).AudioContext = function () {
    const c = { currentTime: 0, destination: {}, close: vi.fn(async () => {}), setSinkId: vi.fn(async () => {}), createBuffer: () => ({ copyToChannel() {} }), createBufferSource: () => ({ connect() {}, start() {} }) };
    ctxs.push(c);
    return c;
  } as unknown;
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: vi.fn(async () => [{ kind: 'audiooutput', deviceId: 'o1', label: 'Speakers' }, { kind: 'audiooutput', deviceId: 'o2', label: 'Headphones' }, { kind: 'audioinput', deviceId: 'm', label: 'Mic' }]) } });
  const bridge = { request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: () => () => {} };
  (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridge };
  return { ctxs, bridge };
}
afterEach(() => {
  document.body.innerHTML = '';
  resetHostPrefs();
  delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop;
  (hostLive.list() as { partId: string; kind: 'video' | 'audio' | 'speaker' }[]).forEach((d) => hostLive.remove(d.partId, d.kind));
});

describe('HostSpeakerPanel', () => {
  it('stays silent and asks nothing until the click; shows the part limits and the volume cap', async () => {
    const { bridge, ctxs } = setup();
    const m = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await flush();
    expect(bridge.request).not.toHaveBeenCalled();
    expect(ctxs).toHaveLength(0);
    expect(m.host.textContent).toMatch(/Use my speaker/);
    expect(m.host.textContent).toMatch(/8-96 kHz/);
    m.unmount();
  });
  it('click: asks for kind speaker, binds a sink to this amp part, badge says Speaker live; unmount closes audio and unbinds', async () => {
    const { bridge, ctxs } = setup();
    const m = mount(<React.Fragment><HostSpeakerPanel partId="amp1" partName="MAX98357A" /><HostLiveBadge /></React.Fragment>);
    await click(m.host, /Use my speaker/);
    expect(bridge.request).toHaveBeenCalledWith(expect.objectContaining({ partId: 'amp1', kind: 'speaker' }));
    expect(getHostSpeakerSink('amp1')).toBeDefined();
    expect(document.body.textContent).toMatch(/Speaker live: MAX98357A/);
    m.unmount();
    expect(ctxs[0].close).toHaveBeenCalled();
    expect(getHostSpeakerSink('amp1')).toBeUndefined();
    expect(hostLive.list()).toEqual([]);
  });
  it('a denied consent leaves everything off', async () => {
    const { bridge, ctxs } = setup();
    bridge.request.mockResolvedValue({ granted: false });
    const m = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await click(m.host, /Use my speaker/);
    expect(getHostSpeakerSink('amp1')).toBeUndefined();
    expect(ctxs).toHaveLength(0);
    expect(m.host.textContent).toMatch(/not allowed/i);
    m.unmount();
  });
  it('mute silences the sink output through the limiter, and the badge has a global mute', async () => {
    setup();
    const m = mount(<React.Fragment><HostSpeakerPanel partId="amp1" partName="MAX98357A" /><HostLiveBadge /></React.Fragment>);
    await click(m.host, /Use my speaker/);
    await click(document.body, /^Mute$/);
    expect(hostPrefs.speakerMuted).toBe(true);
    await click(document.body, /Unmute$/);
    expect(hostPrefs.speakerMuted).toBe(false);
    await click(document.body, /Mute all speakers/);
    expect(hostPrefs.speakerMuted).toBe(true);
    m.unmount();
  });
  it('picker lists outputs only; choosing another stops and asks a new single-use consent for that device', async () => {
    const { bridge, ctxs } = setup();
    const m = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await click(m.host, /Use my speaker/);
    const sel = m.host.querySelector('select') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Speakers', 'Headphones']);
    await act(async () => { sel.value = 'o2'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
    expect(ctxs[0].close).toHaveBeenCalled();
    expect(bridge.request).toHaveBeenCalledTimes(2);
    expect(bridge.request).toHaveBeenLastCalledWith(expect.objectContaining({ deviceId: 'o2', deviceLabel: 'Headphones', kind: 'speaker' }));
    expect(ctxs[1].setSinkId).toHaveBeenCalledWith('o2');
    m.unmount();
  });
  it('warns about feedback when a host microphone is live too, naming the echo-cancellation setting', async () => {
    setup();
    const m = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await click(m.host, /Use my speaker/);
    expect(m.host.textContent).not.toMatch(/feed back/);
    act(() => hostLive.add({ partId: 'mic1', kind: 'audio', label: 'INMP441' }));
    expect(m.host.textContent).toMatch(/feed back.*Echo cancellation is on/);
    m.unmount();
  });
  it('stops when the page is hidden', async () => {
    const { ctxs } = setup();
    const m = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await click(m.host, /Use my speaker/);
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(ctxs[0].close).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    m.unmount();
  });
  it('a saved speaker that is present is used; one that is gone asks again and starts nothing', async () => {
    const { ctxs } = setup();
    rememberedSpeaker.set('amp1', { id: 'o2', label: 'Headphones' });
    const m = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await click(m.host, /Use my speaker/);
    expect(m.host.textContent).toMatch(/Your speaker/);
    expect(rememberedSpeaker.get('amp1')).toEqual({ id: 'o2', label: 'Headphones' });
    m.unmount();
    rememberedSpeaker.set('amp1', { id: 'gone', label: 'Old dock' });
    const before = ctxs.length;
    const m2 = mount(<HostSpeakerPanel partId="amp1" partName="MAX98357A" />);
    await click(m2.host, /Use my speaker/);
    expect(ctxs.length).toBe(before);
    expect(m2.host.textContent).toContain('Your saved speaker "Old dock" is not connected. Choose a speaker again.');
    expect([...m2.host.querySelectorAll('button')].some((b) => /Choose a speaker/.test(b.textContent ?? ''))).toBe(true);
    m2.unmount();
  });
});
