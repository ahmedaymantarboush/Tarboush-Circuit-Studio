// TI Tiva TM4C123G LaunchPad against the two TI documents, opened and read 2026-11-27:
//   SPMU296 (https://www.ti.com/lit/ug/spmu296/spmu296.pdf): Tables 2-2 to 2-6 (J1 to J4, LEDs, switches), and the schematic page (R9 and R10 are 0 ohm: PD0-R9-PB6, PD1-R10-PB7).
//   TM4C123GH6PM datasheet (https://www.ti.com/lit/ds/symlink/tm4c123gh6pm.pdf), June 2014: section 10.1 and 24.13.1 "All GPIO signals are 5-V tolerant when configured as inputs
//   except for PD4, PD5, PB0 and PB1, which are limited to 3.6 V". PD4 and PD5 are not on the LaunchPad headers.
// The header order, port pins, AIN numbers and peripheral types are already pinned in tivaPins.test.ts and match SPMU296.
// UNVERIFIED: the AINx analog mode is not 5 V tolerant (datasheet section 23); the simulator does not know which mode a pin is in, so it warns by the digital rule only.
// Note: SPMU296 Table 2-5 prints Tiva pin 92 for PD1 (J3.4); Table 2-4 prints 62 and the datasheet pin is 62. The catalog does not use the package pin number.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const tiva: any = MCU_CATALOG.find((b) => b.kind === 'tiva-c-tm4c123')!;
const pin = (id: string) => tiva.pins.find((p: any) => p.id === id);
const gpios = tiva.pins.filter((p: any) => p.gpioNumber !== undefined);

describe('Tiva LaunchPad 5 V tolerance (TM4C123GH6PM datasheet)', () => {
  it('PB0 and PB1 (J1.3, J1.4) are limited to 3.6 V, so they are not 5 V tolerant', () => {
    expect(pin('PB0').fiveVoltTolerant).toBe(false);
    expect(pin('PB1').fiveVoltTolerant).toBe(false);
  });
  it('every other GPIO on the headers is 5 V tolerant as an input', () => {
    for (const p of gpios.filter((q: any) => q.id !== 'PB0' && q.id !== 'PB1')) expect([p.id, p.fiveVoltTolerant]).toEqual([p.id, true]);
  });
  it('the board is not marked tolerant as a whole, so the 5 V warning can fire on PB0 and PB1', () => {
    expect(tiva.fiveVoltTolerantDefault).toBe(false);
    expect(String(tiva.specs.Logic)).toMatch(/except PB0 and PB1/);
  });
  it('the 3V3 and 5V supply pins and ground are not signal pins', () => {
    expect([pin('3V3').type, pin('5V').type, pin('GND').type, pin('GND2').type]).toEqual(['vcc', 'vcc', 'gnd', 'gnd']);
  });
  it('R9 and R10 links join PD0 to PB6 and PD1 to PB7 (schematic)', () => {
    expect(tiva.internalLinks).toEqual([['PB6', 'PD0'], ['PB7', 'PD1']]);
  });
});

describe('Tiva LaunchPad card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/tiva-c-tm4c123.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  const urls = ['https://www.ti.com/lit/ug/spmu296/spmu296.pdf', 'https://www.ti.com/lit/ds/symlink/tm4c123gh6pm.pdf'];
  it('the card has the seven sections, the generic-model label, UNVERIFIED notes, and both TI documents are in card and ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/Windows and macOS are unverified/);
    for (const u of urls) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
