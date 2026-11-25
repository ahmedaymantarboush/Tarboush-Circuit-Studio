// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

describe('macOS camera usage description (phase 1; the microphone key is added in phase 2)', () => {
  it('electron-builder mac config declares NSCameraUsageDescription', () => {
    const pkg = JSON.parse(fs.readFileSync('desktop/package.json', 'utf8'));
    const d = pkg.build.mac.extendInfo?.NSCameraUsageDescription;
    expect(typeof d).toBe('string');
    expect(d.length).toBeGreaterThan(20);
  });
  it('the hand-built Info.plist (scripts/build-apps.mjs) declares it too', () => {
    expect(fs.readFileSync('scripts/build-apps.mjs', 'utf8')).toContain('<key>NSCameraUsageDescription</key>');
  });
  it('no microphone key yet: the microphone is denied in phase 1', () => {
    const pkg = fs.readFileSync('desktop/package.json', 'utf8');
    expect(pkg).not.toContain('NSMicrophoneUsageDescription');
  });
});
describe('HostLiveBadge is mounted in the app', () => {
  it('App.tsx renders <HostLiveBadge />', () => {
    expect(fs.readFileSync('src/App.tsx', 'utf8')).toMatch(/<HostLiveBadge\s*\/>/);
  });
});
