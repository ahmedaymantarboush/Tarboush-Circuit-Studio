// Pimoroni Badger 2350 against the official sources, opened 2026-11-27:
//   https://raw.githubusercontent.com/pimoroni/badger2350/main/board/pins.csv (the GPIO map; CHARGE_STAT is EXT_GPIO2, an expander line, not an RP2350 GPIO)
//   https://github.com/pimoroni/badger2350 LICENSE: MIT License, Copyright (c) 2026 Pimoroni Ltd
//   https://shop.pimoroni.com/products/badger-2350 Features: 2.7 in four-level greyscale e-paper 264 x 176, RP2350A dual Cortex-M33 at 250 MHz with 520 KB SRAM,
//   16 MB QSPI flash, 8 MB PSRAM, RM2 (CYW43439) Wi-Fi and Bluetooth, five front buttons, reset, home, USB-C, Qw/ST, SWD.
// The pin map itself is pinned in badger2350Pins.test.ts and matches pins.csv.
// UNVERIFIED: the on-screen order of the pins (the real board has no header), and the RM2 radio lines (GPIO23 to GPIO25 and 29 are not in pins.csv).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const b: any = MCU_CATALOG.find((x) => x.kind === 'badger-2350')!;
const CSV_URL = 'https://raw.githubusercontent.com/pimoroni/badger2350/main/board/pins.csv';
const PAGE_URL = 'https://shop.pimoroni.com/products/badger-2350';

describe('Badger 2350 against the Pimoroni product page', () => {
  it('RP2350A at 250 MHz, 520 KB SRAM, 16 MB flash, 8 MB PSRAM, 3.3 V logic', () => {
    expect([b.clockMhz, b.ramKb, b.flashKb, b.operatingVoltage]).toEqual([250, 520, 16384, 3.3]);
    expect(b.cpu).toMatch(/RP2350A/);
    expect(b.specs.PSRAM).toBe('8 MB');
    expect(b.fiveVoltTolerantDefault).toBe(false);
  });
  it('Wi-Fi, Bluetooth and USB, no user LED on GPIO25', () => {
    expect([b.hasWifi, b.hasBle, b.hasUsb]).toEqual([true, true, true]);
    expect(b.builtInLedGpio).toBeUndefined();
  });
  it('the e-paper is 2.7 in with 264 x 176 pixels', () => {
    expect(b.specs.Display).toMatch(/2\.7/);
    expect(b.specs.Display).toMatch(/264 x 176/);
  });
  it('CHARGE_STAT is an expander line, so it is not a GPIO pin of the catalog', () => {
    expect(b.pins.map((p: any) => p.label).join(' ')).not.toContain('CHARGE_STAT');
  });
});

describe('Badger 2350 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/badger-2350.md`, 'utf8');
  const ledger = JSON.parse(readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8')).entries as any[];
  it('the card has the seven sections, the generic-model label, UNVERIFIED notes and both source URLs', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/Windows and macOS are unverified/);
    expect(card).toContain(CSV_URL);
    expect(card).toContain(PAGE_URL);
  });
  it('pins.csv is recorded with the repository licence (MIT, checked in the repo LICENSE file), not proprietary', () => {
    const e = ledger.find((x) => x.url === CSV_URL);
    expect([e.licence, e.allowedInRepo]).toEqual(['MIT', false]);
    expect(e.notes).toMatch(/MIT/);
  });
  it('the product page entry records the facts read (flash, PSRAM, SRAM)', () => {
    const e = ledger.find((x) => x.url === PAGE_URL);
    expect(e.notes).toMatch(/16 ?MB/);
    expect(e.notes).toMatch(/8 ?MB/);
    expect(e.notes).toMatch(/520 ?KB/);
  });
});
