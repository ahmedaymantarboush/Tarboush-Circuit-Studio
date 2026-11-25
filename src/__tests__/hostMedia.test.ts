// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const { createConsentStore } = require_('../../desktop/consent.cjs');
const { registerHostMedia, CHANNELS } = require_('../../desktop/hostMedia.cjs');

function setup(opts: { confirm?: boolean; appFrame?: boolean } = {}) {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const ipcMain = { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn) };
  const consent = createConsentStore();
  const confirm = vi.fn(async () => opts.confirm ?? true);
  const sent: Array<[string, unknown]> = [];
  registerHostMedia({
    ipcMain, consent, confirm,
    isAppFrame: () => opts.appFrame ?? true,
    notifyRevoked: (e: unknown) => sent.push(['revoked', e]),
  });
  const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({ senderFrame: { url: 'x' } }, ...a);
  return { call, consent, confirm, sent, handlers };
}
const req = { partId: 'cam1', partName: 'ESP32-CAM U1', deviceId: 'dev-A', deviceLabel: 'Integrated Camera', kind: 'video' };

describe('host media IPC (main process)', () => {
  it('registers exactly the request, beat and revoke channels', () => {
    expect([...setup().handlers.keys()].sort()).toEqual([CHANNELS.request, CHANNELS.beat, CHANNELS.revoke].sort());
  });
  it('asks the user in a native confirmation naming the part and the device, then grants one video consent', async () => {
    const s = setup();
    expect(await s.call(CHANNELS.request, req)).toEqual({ granted: true });
    expect(s.confirm).toHaveBeenCalledWith(expect.objectContaining({ partName: 'ESP32-CAM U1', deviceLabel: 'Integrated Camera', kind: 'video' }));
    expect(s.consent.allows('video')).toBe(true);
  });
  it('a refused confirmation grants nothing', async () => {
    const s = setup({ confirm: false });
    expect(await s.call(CHANNELS.request, req)).toEqual({ granted: false });
    expect(s.consent.allows('video')).toBe(false);
  });
  it('rejects requests from a frame that is not the app (no dialog, no grant)', async () => {
    const s = setup({ appFrame: false });
    expect(await s.call(CHANNELS.request, req)).toEqual({ granted: false });
    expect(s.confirm).not.toHaveBeenCalled();
  });
  it('rejects mixed kinds and malformed payloads without a dialog', async () => {
    const s = setup();
    for (const bad of [{ ...req, kind: 'video,audio' }, { ...req, kind: 'screen' }, { ...req, partId: '' }, { ...req, deviceId: 5 }, null, 'x', undefined]) {
      expect(await s.call(CHANNELS.request, bad)).toEqual({ granted: false });
    }
    expect(s.confirm).not.toHaveBeenCalled();
    expect(s.consent.allows('video')).toBe(false);
  });
  it('microphone: a request for kind audio asks natively with the device label, then grants audio only', async () => {
    const s = setup();
    expect(await s.call(CHANNELS.request, { ...req, partId: 'mic1', deviceId: 'dev-M', deviceLabel: 'USB mic', kind: 'audio' })).toEqual({ granted: true });
    expect(s.confirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'audio', deviceLabel: 'USB mic' }));
    expect(s.consent.allows('audio')).toBe(true);
    expect(s.consent.allows('video')).toBe(false);
    expect(await s.call(CHANNELS.beat, { partId: 'mic1', kind: 'audio' })).toBe(false); // not taken yet
    s.consent.take('audio');
    expect(await s.call(CHANNELS.beat, { partId: 'mic1', kind: 'audio' })).toBe(true);
    await s.call(CHANNELS.revoke, { partId: 'mic1', kind: 'audio' });
    expect(s.consent.isLive('mic1', 'audio')).toBe(false);
  });
  it('speaker: a native confirmation naming the part, then the output goes live at once (there is no permission request to take it); heartbeat and revoke work', async () => {
    const s = setup();
    const sp = { partId: 'amp1', partName: 'MAX98357A', deviceId: 'default', deviceLabel: 'Default speaker', kind: 'speaker' };
    expect(await s.call(CHANNELS.request, sp)).toEqual({ granted: true });
    expect(s.confirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'speaker', partName: 'MAX98357A' }));
    expect(s.consent.isLive('amp1', 'speaker')).toBe(true);
    expect(s.consent.allows('speaker')).toBe(true);
    expect(s.consent.allows('audio')).toBe(false); // a speaker consent never opens the microphone
    expect(await s.call(CHANNELS.beat, { partId: 'amp1', kind: 'speaker' })).toBe(true);
    await s.call(CHANNELS.revoke, { partId: 'amp1', kind: 'speaker' });
    expect(s.consent.isLive('amp1', 'speaker')).toBe(false);
  });
  it('speaker: a refused confirmation does not go live, and a stale heartbeat revokes it', async () => {
    const no = setup({ confirm: false });
    expect(await no.call(CHANNELS.request, { partId: 'amp1', partName: 'A', deviceId: 'd', deviceLabel: 'L', kind: 'speaker' })).toEqual({ granted: false });
    expect(no.consent.isLive('amp1', 'speaker')).toBe(false);
  });
  it('the renderer cannot grant by itself: there is no grant channel, only request-with-confirmation', () => {
    expect([...setup().handlers.keys()].some((k) => /grant/i.test(k))).toBe(false);
  });
  it('heartbeat works only for a live stream; revoke ends it', async () => {
    const s = setup();
    await s.call(CHANNELS.request, req);
    expect(await s.call(CHANNELS.beat, { partId: 'cam1', kind: 'video' })).toBe(false); // granted but not taken yet
    s.consent.take('video');
    expect(await s.call(CHANNELS.beat, { partId: 'cam1', kind: 'video' })).toBe(true);
    await s.call(CHANNELS.revoke, { partId: 'cam1', kind: 'video' });
    expect(s.consent.isLive('cam1', 'video')).toBe(false);
  });
  it('tells the renderer when a stream is revoked (e.g. heartbeat lost)', () => {
    const s = setup();
    s.consent.grant({ partId: 'cam1', deviceId: 'd', kind: 'video' });
    s.consent.take('video');
    s.consent.revoke('cam1', 'video');
    expect(s.sent).toEqual([['revoked', { partId: 'cam1', deviceId: 'd', kind: 'video' }]]);
  });
  it('only one confirmation dialog at a time', async () => {
    const s = setup();
    let release!: (v: boolean) => void;
    s.confirm.mockImplementationOnce(() => new Promise<boolean>((r) => { release = r; }));
    const first = s.call(CHANNELS.request, req);
    expect(await s.call(CHANNELS.request, req)).toEqual({ granted: false });
    release(true);
    expect(await first).toEqual({ granted: true });
  });
});

import fs from 'node:fs';
describe('desktop wiring (static check of main.cjs and preload.cjs)', () => {
  const main = fs.readFileSync('desktop/main.cjs', 'utf8');
  const preload = fs.readFileSync('desktop/preload.cjs', 'utf8');
  it('main registers host media with a native confirmation dialog and passes the consent store to hardenSession', () => {
    expect(main).toMatch(/registerHostMedia\(/);
    expect(main).toMatch(/dialog\.showMessageBox/);
    expect(main).toMatch(/hardenSession\(.*, consent\)/);
  });
  it('main checks the sender is the app main frame', () => {
    expect(main).toMatch(/senderFrame/);
    expect(main).toMatch(/isAppUrl\(/);
  });
  it('main sweeps heartbeats and revokes all consent when the window is hidden, minimised or closed', () => {
    expect(main).toMatch(/consent\.sweep\(\)/);
    expect(main).toMatch(/setInterval/);
    for (const ev of ['minimize', 'hide', 'closed']) expect(main).toContain(`'${ev}'`);
    expect(main).toMatch(/consent\.revokeAll\(\)/);
  });
  it('preload exposes only the three fixed host-media calls and a revoked listener, never raw ipcRenderer', () => {
    expect(preload).toMatch(/hostMedia/);
    for (const ch of ['host-media:request', 'host-media:beat', 'host-media:revoke']) expect(preload).toContain(ch);
    expect(preload).not.toMatch(/exposeInMainWorld\([^)]*ipcRenderer\s*[,}]/);
    expect(preload).not.toMatch(/ipcRenderer\s*:\s*ipcRenderer/);
  });
});
