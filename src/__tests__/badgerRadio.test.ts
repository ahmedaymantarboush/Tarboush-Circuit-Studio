// Badger 2350 has a Raspberry Pi RM2 module (CYW43439): Wi-Fi and Bluetooth.
// Source: https://www.adafruit.com/product/6464 (listed in docs/ledgers/sources.json).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { boardHasRadio } from '../components/RadioPanel';

describe('Badger 2350 radio', () => {
  const b = MCU_CATALOG.find((k) => k.kind === 'badger-2350')!;
  it('has Wi-Fi and Bluetooth flags', () => {
    expect(b.hasWifi).toBe(true);
    expect(b.hasBle).toBe(true);
    expect(boardHasRadio(b)).toBe(true);
  });
  it('source is in the ledger', () => {
    const s = JSON.parse(readFileSync('docs/ledgers/sources.json', 'utf8')).entries as { url: string }[];
    expect(s.some((e) => e.url === 'https://www.adafruit.com/product/6464')).toBe(true);
  });
});
