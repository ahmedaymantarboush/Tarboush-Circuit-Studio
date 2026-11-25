// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

describe('macOS camera and microphone usage descriptions', () => {
  it('electron-builder mac config declares NSCameraUsageDescription', () => {
    const pkg = JSON.parse(fs.readFileSync('desktop/package.json', 'utf8'));
    const d = pkg.build.mac.extendInfo?.NSCameraUsageDescription;
    expect(typeof d).toBe('string');
    expect(d.length).toBeGreaterThan(20);
  });
  it('the hand-built Info.plist (scripts/build-apps.mjs) declares it too', () => {
    expect(fs.readFileSync('scripts/build-apps.mjs', 'utf8')).toContain('<key>NSCameraUsageDescription</key>');
  });
  it('electron-builder mac config declares NSMicrophoneUsageDescription', () => {
    const pkg = JSON.parse(fs.readFileSync('desktop/package.json', 'utf8'));
    const d = pkg.build.mac.extendInfo?.NSMicrophoneUsageDescription;
    expect(typeof d).toBe('string');
    expect(d.length).toBeGreaterThan(20);
  });
  it('the hand-built Info.plist declares it too', () => {
    expect(fs.readFileSync('scripts/build-apps.mjs', 'utf8')).toContain('<key>NSMicrophoneUsageDescription</key>');
  });
});
describe('HostLiveBadge is mounted in the app', () => {
  it('App.tsx renders <HostLiveBadge />', () => {
    expect(fs.readFileSync('src/App.tsx', 'utf8')).toMatch(/<HostLiveBadge\s*\/>/);
  });
});
