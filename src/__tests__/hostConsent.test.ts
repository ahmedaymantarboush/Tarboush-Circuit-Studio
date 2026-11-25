// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const { createConsentStore } = require_('../../desktop/consent.cjs');

function mk() {
  let t = 1000;
  const store = createConsentStore({ now: () => t, grantTtlMs: 30_000, heartbeatTimeoutMs: 5_000 });
  return { store, advance: (ms: number) => { t += ms; } };
}
const cam = { partId: 'cam1', deviceId: 'dev-A', kind: 'video' };

describe('host consent store', () => {
  it('has nothing allowed by default', () => {
    const { store } = mk();
    expect(store.take('video')).toBeNull();
    expect(store.allows('video')).toBe(false);
  });
  it('a grant is single-use: one take, then nothing', () => {
    const { store } = mk();
    store.grant(cam);
    expect(store.allows('video')).toBe(true);
    expect(store.take('video')).toMatchObject(cam);
    expect(store.take('video')).toBeNull();
  });
  it('speaker is its own kind and never satisfies video or audio', () => {
    const store = createConsentStore();
    store.grant({ partId: 'amp1', deviceId: 'out', kind: 'speaker' });
    expect(store.allows('audio')).toBe(false);
    expect(store.allows('video')).toBe(false);
    expect(store.take('speaker')).toMatchObject({ partId: 'amp1', kind: 'speaker' });
  });
  it('is per kind: a video grant never satisfies audio, and vice versa', () => {
    const { store } = mk();
    store.grant(cam);
    expect(store.take('audio')).toBeNull();
    expect(store.allows('audio')).toBe(false);
    store.grant({ partId: 'mic1', deviceId: 'dev-M', kind: 'audio' });
    expect(store.take('video')).toMatchObject(cam);
    expect(store.take('audio')).toMatchObject({ partId: 'mic1', kind: 'audio' });
  });
  it('rejects malformed grants (unknown kind, missing ids, both kinds)', () => {
    const { store } = mk();
    for (const bad of [{ ...cam, kind: 'audio,video' }, { ...cam, kind: 'screen' }, { ...cam, partId: '' }, { ...cam, deviceId: undefined }, null, 'x']) {
      expect(() => store.grant(bad as never)).toThrow();
    }
    expect(store.take('video')).toBeNull();
  });
  it('an unused grant expires', () => {
    const { store, advance } = mk();
    store.grant(cam);
    advance(30_001);
    expect(store.allows('video')).toBe(false);
    expect(store.take('video')).toBeNull();
  });
  it('a new grant for the same kind replaces the pending one', () => {
    const { store } = mk();
    store.grant(cam);
    store.grant({ ...cam, deviceId: 'dev-B' });
    expect(store.take('video')).toMatchObject({ deviceId: 'dev-B' });
    expect(store.take('video')).toBeNull();
  });
  it('after take the stream is live until revoked; allows() stays true for checks', () => {
    const { store } = mk();
    store.grant(cam);
    store.take('video');
    expect(store.isLive('cam1', 'video')).toBe(true);
    expect(store.allows('video')).toBe(true);
    store.revoke('cam1', 'video');
    expect(store.isLive('cam1', 'video')).toBe(false);
    expect(store.allows('video')).toBe(false);
  });
  it('heartbeat keeps a live stream; missing heartbeats revoke it', () => {
    const { store, advance } = mk();
    const revoked: unknown[] = [];
    store.onRevoke((e: unknown) => revoked.push(e));
    store.grant(cam);
    store.take('video');
    advance(4_000);
    expect(store.beat('cam1', 'video')).toBe(true);
    advance(4_000);
    expect(store.sweep()).toEqual([]);
    advance(5_001);
    expect(store.sweep()).toEqual([expect.objectContaining(cam)]);
    expect(revoked).toHaveLength(1);
    expect(store.isLive('cam1', 'video')).toBe(false);
    expect(store.beat('cam1', 'video')).toBe(false); // too late, needs a fresh consent
  });
  it('revokeAll clears pending and live consent', () => {
    const { store } = mk();
    store.grant(cam);
    store.grant({ partId: 'mic1', deviceId: 'm', kind: 'audio' });
    store.take('audio');
    store.revokeAll();
    expect(store.allows('video')).toBe(false);
    expect(store.allows('audio')).toBe(false);
  });
});
