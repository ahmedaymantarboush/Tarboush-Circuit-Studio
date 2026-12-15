import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraPreview } from '../components/CameraPreview';
import { HostLiveBadge } from '../components/HostLiveBadge';
import { hostLive } from '../services/hostLive';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const spec = { sensor: 'OV2640', pid: 0x26, ver: 0x42, pins: {} } as never;
const state = { initialized: true, width: 640, height: 480, format: 'JPEG', quality: 12, frames: 0, outstanding: 0 } as never;

function mount(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(el));
  return { host, unmount: () => act(() => root.unmount()) };
}
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

afterEach(() => { document.body.innerHTML = ''; (hostLive.list() as { partId: string; kind: 'video' | 'audio' }[]).forEach((d) => hostLive.remove(d.partId, d.kind)); });

  it('says which pins the camera owns when the sketch drives one of them', async () => {
    // The row this comes from: a student whose LED stopped working will not read the notice list, so the panel says it here.
    const withConflict = { ...(state as object), conflictPins: [5, 18] } as never;
    const m = mount(<CameraPreview spec={spec} state={withConflict} config={{ source: 'pattern' }} boardId="b1" boardName="U1" />);
    await flush();
    expect(m.host.textContent).toMatch(/GPIO5, GPIO18 are owned by the camera/);
    expect(m.host.textContent).toMatch(/writes there do nothing/);
    m.unmount();
    const clean = mount(<CameraPreview spec={spec} state={state} config={{ source: 'pattern' }} boardId="b1" boardName="U1" />);
    await flush();
    expect(clean.host.textContent).not.toMatch(/owned by the camera/);
    clean.unmount();
  });

describe('CameraPreview with the webcam source', () => {
  it('does NOT open the camera just because firmware initialised the sensor; waits for an explicit click', async () => {
    const gum = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum, enumerateDevices: vi.fn(async () => []) } });
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    await flush();
    expect(gum).not.toHaveBeenCalled();
    expect(m.host.textContent).toMatch(/Use my camera/i);
    expect(m.host.textContent).toMatch(/OV2640/);
    m.unmount();
  });
  it('after the click it asks via the bridge, opens a video-only stream, and shows the live badge; unmount stops it', async () => {
    const track = { kind: 'video', stop: vi.fn(), getSettings: () => ({}) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
    const gum = vi.fn(async () => stream);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: gum, enumerateDevices: vi.fn(async () => []) } });
    const bridge = { request: vi.fn(async () => ({ granted: true })), beat: vi.fn(async () => true), revoke: vi.fn(async () => true), onRevoked: () => () => {} };
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { hostMedia: bridge };
    const m = mount(<React.Fragment><CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" /><HostLiveBadge /></React.Fragment>);
    const btn = [...m.host.querySelectorAll('button')].find((b) => /Use my camera/i.test(b.textContent ?? ''))!;
    await act(async () => { btn.click(); });
    await flush();
    expect(bridge.request).toHaveBeenCalledWith(expect.objectContaining({ kind: 'video' }));
    expect(gum).toHaveBeenCalledTimes(1);
    expect((gum.mock.calls[0] as unknown[])[0]).toMatchObject({ audio: false });
    expect(m.host.textContent).toMatch(/Camera live/i);
    m.unmount();
    expect(track.stop).toHaveBeenCalled();
    expect(hostLive.list()).toEqual([]);
    delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop;
  });
  it('the badge Stop button stops the stream', async () => {
    const stop = vi.fn();
    hostLive.add({ partId: 'p', kind: 'video', label: 'U1', stop });
    const m = mount(<HostLiveBadge />);
    expect(m.host.textContent).toMatch(/Camera live: U1/);
    const btn = m.host.querySelector('button')!;
    act(() => btn.click());
    expect(stop).toHaveBeenCalled();
    m.unmount();
  });
  it('stops the stream when the page is hidden (backgrounded)', async () => {
    const track = { kind: 'video', stop: vi.fn(), getSettings: () => ({}) };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => stream), enumerateDevices: vi.fn(async () => []) } });
    const m = mount(<CameraPreview spec={spec} state={state} config={{ source: 'webcam' }} boardId="b1" boardName="U1" />);
    const btn = [...m.host.querySelectorAll('button')].find((b) => /Use my camera/i.test(b.textContent ?? ''))!;
    await act(async () => { btn.click(); });
    await flush();
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(track.stop).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    m.unmount();
  });
});
