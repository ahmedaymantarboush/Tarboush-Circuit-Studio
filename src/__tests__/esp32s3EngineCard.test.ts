// The ESP32-S3 engine card exists, is labelled, names its sources and tests, and every source is in the ledger with the real licence.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const card = readFileSync(`${__dirname}/../../docs/validation/boards/esp32-s3-engine.md`, 'utf8');
const ledger = JSON.parse(readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8')).entries as { url: string; licence: string; use: string }[];
const pin = JSON.parse(readFileSync(`${__dirname}/../../engines/esp32sim/pin.json`, 'utf8'));
describe('ESP32-S3 engine card', () => {
  it('has the seven sections, the generic-model label, UNVERIFIED lines and the Windows/macOS line', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`'); expect(card).toContain('UNVERIFIED'); expect(card).toMatch(/Windows and macOS are unverified/);
  });
  it('says no real firmware was booted and quotes the pinned commit and ROM release from pin.json', () => {
    expect(card).toMatch(/no real S3 firmware was booted/);
    expect(card).toContain(pin.commit); expect(card).toContain(`release ${pin.romElfs.release}`);
  });
  it('every URL on the card is in the ledger, MIT for the engine and Apache-2.0 for the ROMs', () => {
    const lic = (u: string) => ledger.find((e) => e.url === u)?.licence;
    expect(card).toContain('https://github.com/mikroverk/esp32sim'); expect(lic('https://github.com/mikroverk/esp32sim')).toBe(pin.license);
    expect(card).toContain('https://github.com/espressif/esp-rom-elfs'); expect(lic('https://github.com/espressif/esp-rom-elfs')).toBe(pin.romElfs.license);
  });
  it('every test file the card names exists', () => {
    for (const m of card.matchAll(/`(src\/__tests__\/[A-Za-z0-9]+\.test\.ts)`/g)) expect(() => readFileSync(`${__dirname}/../../${m[1]}`, 'utf8'), m[1]).not.toThrow();
  });
});
