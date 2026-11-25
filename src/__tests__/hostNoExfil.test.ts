// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

// Host camera frames/audio must never leave the renderer. This test fails if a host-device module gains a network or
// persistence path, or if the CSP / desktop preload start allowing one.
const HOST_MODULES = ['src/services/hostCamera.ts', 'src/services/hostLive.ts', 'src/services/hostFrames.ts', 'src/services/hostMic.ts', 'src/services/hostSpeaker.ts', 'src/services/hostAudio.ts', 'src/services/hostAudioCapture.ts', 'desktop/consent.cjs', 'desktop/hostMedia.cjs'];
const FORBIDDEN = [
  /\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /sendBeacon/, /\bEventSource\b/, /RTCPeerConnection/,
  /localStorage/, /sessionStorage/, /indexedDB/, /\.toDataURL\s*\(/, /\.toBlob\s*\(/, /MediaRecorder/, /createWriteStream|writeFile/,
  /require\(['"](?:node:)?(?:http|https|net|dgram|child_process)['"]\)/,
];

describe('host device data never leaves the renderer', () => {
  for (const f of HOST_MODULES) {
    it(`${f} has no network, recording or storage path`, () => {
      const src = fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
      expect(FORBIDDEN.filter((re) => re.test(src)).map(String)).toEqual([]);
    });
  }
  it('src/services/hostFrameCanvas.ts may encode JPEG in memory but has no network or storage path', () => {
    const src = fs.readFileSync('src/services/hostFrameCanvas.ts', 'utf8').replace(/\/\/.*$/gm, '');
    expect(FORBIDDEN.filter((re) => !/toBlob/.test(String(re)) && re.test(src)).map(String)).toEqual([]);
  });
  it('CSP connect-src still only lists the three known hosts (no new network target)', () => {
    const sec = fs.readFileSync('desktop/security.cjs', 'utf8');
    const m = sec.match(/CONNECT_HOSTS = \[([\s\S]*?)\]/)!;
    const hosts = [...m[1].matchAll(/'(https:\/\/[^']+)'/g)].map((x) => x[1]);
    expect(hosts).toEqual(['https://generativelanguage.googleapis.com', 'https://archive.org', 'https://en.wikipedia.org']);
  });
  it('the desktop bridge passes only ids and labels over IPC, never frames or samples', () => {
    const hm = fs.readFileSync('desktop/hostMedia.cjs', 'utf8');
    expect(hm).not.toMatch(/ArrayBuffer|Buffer|Uint8Array|ImageData|Blob/);
  });
  it('saved projects cannot contain host frames: the camera config only keeps source and a user-chosen image', () => {
    const types = fs.readFileSync('src/types/circuit.ts', 'utf8');
    const cfg = types.match(/export interface BoardCameraConfig \{[\s\S]*?\n\}/)![0];
    expect(cfg).not.toMatch(/stream|frame|webcam.*(data|url)/i);
  });
});
