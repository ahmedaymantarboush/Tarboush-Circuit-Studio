// Board pinouts against the Espressif sheets (opened 2026-11-26): ESP32-S3-DevKitC-1 user guide v1.1 header tables J1/J3, ESP32-S3-WROOM-1 datasheet v1.8
// Table 3-1, ESP32 datasheet v5.3 Table 2-1 / strapping table, and the camera pin map in the AI-Thinker sample (handsontec ESP32-CAM.pdf).
// What no opened page shows (S3-CAM header, camera maps of the S3 board, ESP32-CAM header order) is NOT asserted here and is flagged UNVERIFIED in the cards.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const card = (k: string) => readFileSync(`${__dirname}/../../docs/validation/boards/${k}.md`, 'utf8');
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const gpios = (k: string) => getBoardDefinition(k).pins.filter((p: any) => p.gpioNumber !== undefined).map((p: any) => p.gpioNumber as number);
const note = (k: string, g: number) => String((getBoardDefinition(k).pins.find((p: any) => p.gpioNumber === g) as any)?.strappingNote ?? '');

// ESP32-S3 module pin table: IO0..IO21, IO35..IO42, RXD0 (GPIO44), TXD0 (GPIO43), IO45..IO48. No GPIO22 to GPIO34.
const S3_GPIOS = new Set([...Array(22).keys(), 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48]);
const S3_BOARDS = ['esp32-s3-n16r8', 'esp32-s3-cam-n16r8'];

describe('ESP32-S3-DevKitC-1 N16R8 header matches the user guide J1 and J3 tables (v1.1)', () => {
  const pins = getBoardDefinition('esp32-s3-n16r8').pins as any[];
  const left = pins.slice(0, 22);
  const right = pins.slice(22);
  it('J1: 3V3 3V3 RST then GPIO 4 5 6 7 15 16 17 18 8 3 46 9 10 11 12 13 14 then 5V and GND', () => {
    expect(left.map((p) => p.type)).toEqual(['vcc', 'vcc', 'passive', ...Array(17).fill(expect.stringMatching(/adc|gpio|i2c|spi/)), 'vcc', 'gnd']);
    expect(left.slice(3, 20).map((p) => p.gpioNumber)).toEqual([4, 5, 6, 7, 15, 16, 17, 18, 8, 3, 46, 9, 10, 11, 12, 13, 14]);
    expect(left[2].id).toBe('RST');
  });
  it('J3: GND, TX 43, RX 44, then GPIO 1 2 42 41 40 39 38 37 36 35 0 45 48 47 21 20 19, then two GND', () => {
    expect(right.map((p) => p.type).slice(0, 1)).toEqual(['gnd']);
    expect(right.slice(1, 20).map((p) => p.gpioNumber)).toEqual([43, 44, 1, 2, 42, 41, 40, 39, 38, 37, 36, 35, 0, 45, 48, 47, 21, 20, 19]);
    expect(right.slice(20).map((p) => p.type)).toEqual(['gnd', 'gnd']);
  });
});

describe.each(S3_BOARDS)('%s against the ESP32-S3-WROOM-1 module table', (k) => {
  it('exposes only GPIO numbers the module has (no GPIO22 to GPIO34)', () => {
    for (const g of gpios(k)) expect(S3_GPIOS.has(g)).toBe(true);
  });
  it('GPIO35, 36, 37 are marked reserved (octal PSRAM, footnote b of Table 3-1)', () => {
    for (const g of [35, 36, 37]) expect(note(k, g)).toMatch(/octal PSRAM/i);
  });
  it('GPIO19 is USB D- and GPIO20 is USB D+; GPIO43 is TX and GPIO44 is RX (U0TXD / U0RXD)', () => {
    const pins = getBoardDefinition(k).pins as any[];
    expect(pins.find((p) => p.gpioNumber === 19).label).toContain('D-');
    expect(pins.find((p) => p.gpioNumber === 20).label).toContain('D+');
    expect(pins.find((p) => p.gpioNumber === 43).type).toBe('uart_tx');
    expect(pins.find((p) => p.gpioNumber === 44).type).toBe('uart_rx');
  });
  it('the strapping pins on the header (GPIO0, 3, 45, 46) carry a strapping note', () => {
    for (const g of [0, 3, 45, 46]) expect(note(k, g)).toMatch(/strapping/i);
  });
});

describe('ESP32-S3-DevKitC-1 RGB LED: the initial version is GPIO48, v1.1 is GPIO38 (user guide, Hardware Revision Details)', () => {
  it('the pin note names GPIO38 for v1.1 and GPIO48 for the initial version', () => {
    expect(note('esp32-s3-n16r8', 38)).toMatch(/v1\.1/);
    expect(note('esp32-s3-n16r8', 38)).toMatch(/initial version.*48/);
  });
  it('both revisions are selectable (see boardRevisions.test.ts); the default stays the initial version, GPIO48', () => {
    expect(getBoardDefinition('esp32-s3-n16r8').builtInLedGpio).toBe(48);
    expect(getBoardDefinition('esp32-s3-n16r8', [], 'v1.1').builtInLedGpio).toBe(38);
  });
});

describe('AI-Thinker ESP32-CAM against the ESP32 datasheet and the AI-Thinker camera map', () => {
  const k = 'esp32-cam';
  it('exposes no input-only pin (GPIO34, 35, 36, 39 are used by the camera and not on the header) and no GPIO6 to GPIO11 (flash)', () => {
    for (const g of gpios(k)) { expect([34, 35, 36, 39, 6, 7, 8, 9, 10, 11]).not.toContain(g); expect(g).toBeLessThanOrEqual(33); }
  });
  it('strapping pins of the ESP32 table (GPIO0, GPIO2, MTDI = GPIO12, MTDO = GPIO15) are noted; SD pins match the HS2 functions', () => {
    for (const g of [0, 2, 12, 15]) expect(note(k, g)).toMatch(/strapping|flash mode/i);
    expect(note(k, 12)).toContain('HS2_DATA2');
    expect(note(k, 13)).toContain('HS2_DATA3');
    expect(note(k, 15)).toContain('HS2_CMD');
    expect(note(k, 14)).toContain('HS2_CLK');
    expect(note(k, 2)).toContain('HS2_DATA0');
    expect(note(k, 4)).toContain('HS2_DATA1');
  });
  it('camera pin map equals the AI-Thinker sample (PWDN 32, XCLK 0, SIOD 26, SIOC 27, Y2..Y9 = 5 18 19 21 36 39 34 35, VSYNC 25, HREF 23, PCLK 22)', () => {
    expect((getBoardDefinition(k) as any).camera.pins).toEqual({ pwdn: 32, reset: -1, xclk: 0, siod: 26, sioc: 27, d0: 5, d1: 18, d2: 19, d3: 21, d4: 36, d5: 39, d6: 34, d7: 35, vsync: 25, href: 23, pclk: 22 });
  });
  it('UART0 is GPIO3 RX and GPIO1 TX (ESP32 datasheet U0RXD GPIO3, U0TXD GPIO1)', () => {
    const pins = getBoardDefinition(k).pins as any[];
    expect(pins.find((p) => p.gpioNumber === 3).type).toBe('uart_rx');
    expect(pins.find((p) => p.gpioNumber === 1).type).toBe('uart_tx');
  });
});

describe.each([['esp32-s3-n16r8', 'DevKitC-1'], ['esp32-s3-cam-n16r8', 'UNVERIFIED'], ['esp32-cam', 'UNVERIFIED'], ['esp32-p4', 'UNVERIFIED'], ['microbit-v2', 'UNVERIFIED']])('card for %s', (k, word) => {
  it('has the catalog kind, one accuracy label, the opened sources and the unverified list', () => {
    const t = card(k);
    expect(t).toContain(`Catalog kind: \`${k}\``);
    expect(t).toMatch(/^## Accuracy label\s*\n+\s*`generic-model`/m);
    expect(t).toContain(word);
    expect(t).toContain('UNVERIFIED');
  });
  it('every URL in the card Sources is in the ledger', () => {
    const t = card(k);
    const urls = (/^## Sources[\s\S]*?(?=^## )/m.exec(t)![0].match(/https?:\/\/[^\s,)]+/g) ?? []).map((u) => u.replace(/[.;]+$/, ''));
    expect(urls.length).toBeGreaterThan(0);
    for (const h of ['Part', 'Accuracy label', 'Sources', 'Model', 'Test cases', 'Known limits', 'Status']) expect(t).toMatch(new RegExp(`^## ${h}\\b`, 'm'));
    for (const u of urls) expect(ledger).toContain(u);
  });
});

describe('the micro:bit card covers both boards', () => {
  it('names microbit-v1 as well', () => {
    expect(card('microbit-v2')).toContain('`microbit-v1`');
  });
});
