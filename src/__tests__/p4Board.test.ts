// ESP32-P4-Function-EV-Board: header J1 (40 pins) from the Espressif user guides, v1.5.2 and v1.4 (Header Block tables, opened 2026-11-26).
// v1.5.2 removed GPIO24 and GPIO25 from the header (pins 27 and 28 are NC); v1.4 has them.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

// Header pin number -> name in the guide: a number is GPIOn, P3 = 3V3, P5 = 5V, G = GND, NC = no connection.
const J1_V152: Array<string | number> = ['P3', 'P5', 7, 'P5', 8, 'G', 23, 37, 'G', 38, 21, 22, 20, 'G', 6, 5, 'P3', 4, 3, 'G', 2, 1, 0, 36, 'G', 32, 'NC', 'NC', 33, 'G', 26, 54, 48, 'G', 53, 46, 47, 27, 'G', 45];
const J1_V14 = J1_V152.map((v, i) => (i === 26 ? 24 : i === 27 ? 25 : v));

const byHeaderNumber = (rev?: string) => {
  const pins = getBoardDefinition('esp32-p4', [], rev).pins as any[];
  const left = pins.filter((p) => p.side === 'left').sort((a, b) => a.offset - b.offset);
  const right = pins.filter((p) => p.side === 'right').sort((a, b) => a.offset - b.offset);
  const out: any[] = [];
  for (let i = 0; i < 20; i++) { out.push(left[i]); out.push(right[i]); } // header numbers 1,2,3,4...
  return out;
};
const kindOf = (p: any) => (p.gpioNumber !== undefined ? p.gpioNumber : p.type === 'gnd' ? 'G' : p.id.startsWith('3V3') ? 'P3' : p.id.startsWith('5V') ? 'P5' : 'NC');

describe.each([[undefined, J1_V152, 'v1.5.2 (default)'], ['v1.5.2', J1_V152, 'v1.5.2'], ['v1.4', J1_V14, 'v1.4']])('esp32-p4 header, revision %s (%s)', (rev, expected, _name) => {
  it('has the 40 header pins in the guide order', () => {
    const pins = byHeaderNumber(rev as string | undefined);
    expect(pins).toHaveLength(40);
    expect(pins.map(kindOf)).toEqual(expected);
  });
  it('pin ids are unique', () => {
    const ids = byHeaderNumber(rev as string | undefined).map((p) => p.id);
    expect(new Set(ids).size).toBe(40);
  });
});

describe('esp32-p4 pins and revisions', () => {
  it('is no longer the ESP32-S3 header: P4 GPIO numbers up to 54, none of the S3-only GPIO47..48 set beyond the guide', () => {
    const g = (getBoardDefinition('esp32-p4').pins as any[]).filter((p) => p.gpioNumber !== undefined).map((p) => p.gpioNumber);
    expect(Math.max(...g)).toBe(54);
    expect(g).not.toContain(19); // S3 USB D- is not on the P4 header
    expect(g).toContain(37); expect(g).toContain(38);
  });
  it('UART0 is TX = GPIO37 and RX = GPIO38 (U0TXD, U0RXD in the guide)', () => {
    const pins = getBoardDefinition('esp32-p4').pins as any[];
    expect(pins.find((p) => p.gpioNumber === 37).type).toBe('uart_tx');
    expect(pins.find((p) => p.gpioNumber === 38).type).toBe('uart_rx');
  });
  it('GPIO0, GPIO1 and GPIO45 carry a note that they are NC on the board unless the resistors are moved', () => {
    const pins = getBoardDefinition('esp32-p4').pins as any[];
    for (const g of [0, 1, 45]) expect(pins.find((p) => p.gpioNumber === g).strappingNote).toMatch(/resistor|R\d+/i);
  });
  it('offers v1.5.2 (default) and v1.4, labelled with what differs, in English and Arabic', () => {
    const r = getBoardDefinition('esp32-p4').revisions!;
    expect(r.map((x) => x.id)).toEqual(['v1.5.2', 'v1.4']);
    expect(r[0].label).toContain('v1.5.2'); expect(r[1].label).toContain('GPIO24');
    for (const x of r) expect(x.labelAr).toMatch(/[\u0600-\u06FF]/);
  });
  it('the drawn board is as tall as its 20 header rows (36 + 19 x 16 + 24), not the 22-row S3 board', () => {
    expect(getBoardDefinition('esp32-p4').height).toBe(36 + 19 * 16 + 24);
  });
  it('an unknown revision gives the default pins', () => {
    expect(getBoardDefinition('esp32-p4', [], 'v9').pins).toBe(getBoardDefinition('esp32-p4').pins);
  });
});
