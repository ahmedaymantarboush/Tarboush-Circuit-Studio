// @vitest-environment node
// ESP8266EX datasheet (https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf, ledger), Table 2-1 pins 18 to 23 and Tables 4-1, 4-2:
// GPIO9 and GPIO10 are SDIO_DATA_2 / SDIO_DATA_3 (SPIHD, SPIWP), GPIO6 to GPIO11 are the SDIO/SPI lines. GPIO16 is pin 8 (XPD_DCDC), deep-sleep wake-up.
// The NodeMCU exposes GPIO9 and GPIO10 (SD2, SD3) on its header, so those two carry a warning note. The D1 mini exposes none of GPIO6 to GPIO11.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

describe('ESP8266 flash-line pins', () => {
  const nm = getBoardDefinition('esp8266-nodemcu');
  const by = (n: number) => nm.pins.find((p) => p.gpioNumber === n)!;
  it('NodeMCU GPIO9 and GPIO10 warn that they are the SDIO/SPI flash lines, ids unchanged', () => {
    for (const n of [9, 10]) {
      expect(by(n).id).toBe(`GPIO${n}`);
      expect(by(n).strappingNote, `GPIO${n}`).toMatch(/SPI/);
      expect(by(n).strappingNote, `GPIO${n}`).toMatch(/flash/i);
      expect(by(n).strappingNote, `GPIO${n}`).toMatch(/UNVERIFIED/);
    }
  });
  it('GPIO16 notes the deep-sleep wake-up link to RST', () => {
    expect(by(16).strappingNote).toMatch(/deep-sleep/);
    expect(by(16).strappingNote).toMatch(/RST/);
    // ESP8266 Arduino core reference: interrupts work on any GPIO except GPIO16; software PWM works on pins 0 to 16, so the note must not claim a PWM limit
    expect(by(16).strappingNote).toMatch(/interrupts work on any GPIO except GPIO16/);
    expect(by(16).strappingNote).not.toMatch(/no PWM/i);
  });
  it('no other NodeMCU GPIO pin is in 6 to 11, and the D1 mini exposes none of them', () => {
    expect(nm.pins.filter((p) => p.gpioNumber !== undefined && p.gpioNumber >= 6 && p.gpioNumber <= 11).map((p) => p.gpioNumber).sort((a, b) => (a as number) - (b as number))).toEqual([9, 10]);
    expect(getBoardDefinition('wemos-d1-mini').pins.filter((p) => p.gpioNumber !== undefined && p.gpioNumber >= 6 && p.gpioNumber <= 11)).toEqual([]);
  });
  it('the NodeMCU card names the datasheet tables and the flash-line warning', () => {
    const t = readFileSync('docs/validation/boards/esp8266-nodemcu.md', 'utf8');
    expect(t).toMatch(/GPIO9 and GPIO10/);
    expect(t).toMatch(/Table 2-1/);
    expect(t).toContain('https://arduino-esp8266.readthedocs.io/en/latest/reference.html');
    expect(t).toContain('https://www.espressif.com/sites/default/files/documentation/0a-esp8266ex_datasheet_en.pdf');
  });
});
