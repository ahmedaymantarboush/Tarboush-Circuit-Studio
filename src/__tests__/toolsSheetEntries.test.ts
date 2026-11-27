import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { EBEN } from '../services/editorBarStrings';

// The phone "Tools" tab is where phone users look for things: it must open Wi-Fi/BLE and Realistic noise.
const app = readFileSync('src/App.tsx', 'utf8');
const start = app.indexOf("mobileEditorTab === 'tools'");
const sheet = app.slice(start, start + 6000);
describe('phone Tools tab entries', () => {
  it('has a Wi-Fi / BLE button that opens the radio panel', () => {
    expect(sheet).toMatch(/data-testid="tools-radio"[^>]*onClick=\{\(\) => setShowRadio\(true\)\}|onClick=\{\(\) => setShowRadio\(true\)\}[^>]*data-testid="tools-radio"/);
    expect(sheet).toContain("ebt('mobRadio')"); expect(EBEN.mobRadio).toContain('Wi-Fi / BLE');
  });
  it('has a Realistic noise button that opens the noise panel', () => {
    expect(sheet).toMatch(/data-testid="tools-noise"[^>]*onClick=\{\(\) => setShowNoise\(true\)\}|onClick=\{\(\) => setShowNoise\(true\)\}[^>]*data-testid="tools-noise"/);
    expect(sheet).toContain("ebt('mobNoise')"); expect(EBEN.mobNoise).toBe('Realistic noise');
  });
  it('the buttons are in the tools tab, before the Share button', () => {
    expect(sheet.indexOf('tools-noise')).toBeGreaterThan(0); expect(sheet.indexOf('tools-noise')).toBeLessThan(sheet.indexOf("ebt('mobShare')"));
  });
});
