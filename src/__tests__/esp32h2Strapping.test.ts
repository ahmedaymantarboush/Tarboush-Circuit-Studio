// @vitest-environment node
// ESP32-H2 strapping pins: the ESP32-H2 datasheet v1.3 lists three, GPIO8, GPIO9 and GPIO25 (Features list, Table 3-1 "Default Configuration of Strapping Pins":
// GPIO8 floating, GPIO9 weak pull-up, GPIO25 floating; GPIO8 and GPIO9 pick the boot mode, GPIO25 picks the JTAG signal source). Opened 2026-11-27 from
// https://www.espressif.com/sites/default/files/documentation/esp32-h2_datasheet_en.pdf (ledger). GPIO25 is the MOSI pin of the DevKitM-1 header.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const b = getBoardDefinition('esp32-h2');
describe('ESP32-H2 strapping pins', () => {
  it('exactly GPIO8, GPIO9 and GPIO25 carry a strapping note, and no other pin does', () => {
    const s = b.pins.filter((p) => p.strappingNote).map((p) => p.gpioNumber).sort((x, y) => (x as number) - (y as number));
    expect(s).toEqual([8, 9, 25]);
  });
  it('GPIO25 keeps its id, MOSI type and label', () => {
    const p = b.pins.find((q) => q.id === 'GPIO25')!;
    expect([p.type, p.label, p.gpioNumber]).toEqual(['spi_mosi', 'GPIO25/MOSI', 25]);
  });
  it('the card names GPIO25 as a strapping pin and cites the datasheet in the ledger', () => {
    const card = readFileSync('docs/validation/boards/esp32-h2.md', 'utf8');
    expect(card).toMatch(/GPIO8, GPIO9 and GPIO25/);
    const url = 'https://www.espressif.com/sites/default/files/documentation/esp32-h2_datasheet_en.pdf';
    expect(card).toContain(url);
    expect(readFileSync('docs/ledgers/sources.json', 'utf8')).toContain(url);
  });
});
