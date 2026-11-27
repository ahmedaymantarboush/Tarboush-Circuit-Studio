// Plain `esp32-s3` kind (ESP32-S3-DevKitC-1) against the Espressif user guide v1.1 (opened 2026-11-27):
// header tables J1 and J3, and the module table (N16R8, N8, N8R2). The guide does not say which module the plain kind is.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const card = readFileSync(`${__dirname}/../../docs/validation/boards/esp32-s3.md`, 'utf8');
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const def = getBoardDefinition('esp32-s3') as any;
const pins = def.pins as any[];

describe('esp32-s3 (ESP32-S3-DevKitC-1) against the user guide v1.1', () => {
  it('J1 order: 3V3 3V3 RST then GPIO 4 5 6 7 15 16 17 18 8 3 46 9 10 11 12 13 14, 5V, GND', () => {
    const left = pins.slice(0, 22);
    expect(left.map((p) => p.id).slice(0, 3)).toEqual(['3V3', '3V3_2', 'RST']);
    expect(left.slice(3, 20).map((p) => p.gpioNumber)).toEqual([4, 5, 6, 7, 15, 16, 17, 18, 8, 3, 46, 9, 10, 11, 12, 13, 14]);
    expect(left.slice(20).map((p) => p.type)).toEqual(['vcc', 'gnd']);
  });
  it('J3 order: GND, TX 43, RX 44, GPIO 1 2 42 41 40 39 38 37 36 35 0 45 48 47 21 20 19, GND, GND', () => {
    const right = pins.slice(22);
    expect(right[0].type).toBe('gnd');
    expect(right.slice(1, 20).map((p) => p.gpioNumber)).toEqual([43, 44, 1, 2, 42, 41, 40, 39, 38, 37, 36, 35, 0, 45, 48, 47, 21, 20, 19]);
    expect(right.slice(20).map((p) => p.type)).toEqual(['gnd', 'gnd']);
  });
  it('every pin id and type in header order (J1 then J3)', () => {
    expect(pins.map((p) => p.id)).toEqual([
      '3V3', '3V3_2', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V', 'GND',
      'GND2', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37', 'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND3', 'GND4',
    ]);
    expect(pins[2].type).toBe('passive');
    expect(pins.filter((p) => p.type === 'vcc').map((p) => p.id)).toEqual(['3V3', '3V3_2', '5V']);
    expect(pins.filter((p) => p.type === 'gnd').length).toBe(4);
  });
  it('does not claim a module the guide does not list: no "8 MB Octal" PSRAM spec', () => {
    expect(JSON.stringify(def.specs)).not.toMatch(/octal/i);
    expect(def.flashKb).toBe(8192);
    // Guide module table: N8 has no PSRAM, N8R2 has 2 MB. Both 8 MB flash parts must be named.
    expect(def.specs.PSRAM).toBe('None (N8) or 2 MB (N8R2)');
  });
  it('the card names its source and the module variants, and flags the unknown module', () => {
    expect(card).toContain('https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html');
    expect(ledger).toContain('esp32-s3-devkitc-1/user_guide_v1.1.html');
    expect(card).toMatch(/N8R2/);
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toContain('generic-model');
    expect(card).toContain('Windows and macOS are unverified');
  });
});
