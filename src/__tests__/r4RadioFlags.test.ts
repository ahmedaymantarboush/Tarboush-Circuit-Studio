// The Uno R4 WiFi has an ESP32-S3 for Wi-Fi and Bluetooth (Arduino docs, listed in docs/ledgers/sources.json), so its catalog entry says so.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { boardHasRadio } from '../components/RadioPanel';

describe('Uno R4 WiFi radio flags', () => {
  const r4 = MCU_CATALOG.find((b) => b.kind === 'arduino-uno-r4-wifi')!;
  it('catalog entry has hasWifi and hasBle, and the plain Uno still has neither', () => {
    expect(r4.hasWifi).toBe(true);
    expect(r4.hasBle).toBe(true);
    const uno = MCU_CATALOG.find((b) => b.kind === 'arduino-uno')!;
    expect(!!uno.hasWifi || !!uno.hasBle).toBe(false);
  });
  it('the panel decides from the flags alone, not from the name', () => {
    expect(boardHasRadio(r4)).toBe(true);
    expect(boardHasRadio({ kind: 'some-wifi-name', hasWifi: false, hasBle: false } as never)).toBe(false);
  });
  it('the source is in the sources ledger', () => {
    const s = JSON.parse(readFileSync('docs/ledgers/sources.json', 'utf8')).entries as { url: string; name: string }[];
    expect(s.some((e) => e.url === 'https://docs.arduino.cc/hardware/uno-r4-wifi/' && /R4 WiFi/.test(e.name))).toBe(true);
  });
});
