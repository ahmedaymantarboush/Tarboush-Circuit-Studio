// Arduino Mega 2560: the D22 to D53 header is drawn as the real 2x18 double row (a block with absolute pin positions).
// Source: A000067 full pinout drawing, "Digital pins D22-D53" (USB at the top of the drawing): even numbers in the left column, odd in the right,
// D22/D23 in the top row down to D52/D53, then GND. The A000067 schematic draws the same header as (53,52) at the top; that is the same
// header turned 180 degrees (rows reversed and columns swapped). Pin ids, labels, types and numbers are unchanged, so saved wires still load.
// The +5V pair on top and the second GND of the header are the same nets as 5V and GND (not separate pins here).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG, getBoardDefinition } from '../catalog/mcuCatalog';
import { legacyPinLocal } from '../parts/partSchema';
import { exportSchematicSvg } from '../services/exportService';
import { circuit } from './golden/harness';

const b = MCU_CATALOG.find((x) => x.kind === 'arduino-mega')!;
const pos = (i: string) => legacyPinLocal(b.width, b.height, b.pins.find((p) => p.id === i)!);
const before = JSON.parse(readFileSync('src/__tests__/fixtures/megaPinIds.json', 'utf8')) as Array<Record<string, unknown>>;

describe('Mega 2560 D22 to D53 double-row block', () => {
  it('every pin id, label, type, gpio, adc, port and bit is exactly as before (saved wires load)', () => {
    const now = b.pins.map((p) => ({ id: p.id, label: p.label, type: p.type, gpioNumber: p.gpioNumber ?? null, adcChannel: p.adcChannel ?? null, avrPort: p.avrPort ?? null, avrBit: p.avrBit ?? null }))
      .sort((x, y) => x.id.localeCompare(y.id));
    expect(now).toEqual(before);
  });
  it('rows: D22 and D23 share the top row, D52 and D53 the last row, even left, odd right', () => {
    for (let n = 22; n <= 52; n += 2) {
      const l = pos(`D${n}`), r = pos(`D${n + 1}`);
      expect(l.y, `D${n}/D${n + 1} same row`).toBe(r.y);
      expect(l.x, `D${n} left of D${n + 1}`).toBeLessThan(r.x);
      if (n > 22) expect(l.y, `D${n} below D${n - 2}`).toBeGreaterThan(pos(`D${n - 2}`).y);
    }
    expect(pos('GND4').x).toBe(pos('D22').x);
    expect(pos('GND4').y).toBeGreaterThan(pos('D52').y);
  });
  it('the block is below the power, analog and digital headers and inside the board', () => {
    const stack = b.pins.filter((p) => !/^D(2[2-9]|3\d|4\d|5[0-3])$|^GND4$/.test(p.id));
    const lowest = Math.max(...stack.map((p) => pos(p.id).y));
    for (const p of b.pins.filter((q) => !stack.includes(q))) {
      const q = pos(p.id);
      expect(q.y, p.id).toBeGreaterThan(lowest);
      expect(q.x, p.id).toBeGreaterThan(0); expect(q.x, p.id).toBeLessThan(b.width);
      expect(q.y, p.id).toBeLessThanOrEqual(b.height);
    }
  });
  it('no two pins are closer than 14 px, and the labels of the two columns point outward', () => {
    for (let i = 0; i < b.pins.length; i++) for (let j = i + 1; j < b.pins.length; j++) {
      const a = pos(b.pins[i].id), c = pos(b.pins[j].id);
      expect(Math.hypot(a.x - c.x, a.y - c.y), `${b.pins[i].id} ${b.pins[j].id}`).toBeGreaterThanOrEqual(14);
    }
    expect(b.pins.find((p) => p.id === 'D22')!.side).toBe('right'); // label drawn to the left of the left column
    expect(b.pins.find((p) => p.id === 'D23')!.side).toBe('left');
  });
  it('the SVG export puts a block pin where the board draws it, not on the board edge', () => {
    const p: any = circuit([], []);
    p.boards = [{ id: 'm', boardKind: 'arduino-mega', x: 100, y: 200, languageMode: 'arduino' }];
    const svg = exportSchematicSvg(p);
    const d = pos('D22');
    expect(svg).toContain(`cx="${100 + d.x}" cy="${200 + d.y}" r="3.5"`);
  });
  it('the card says header drawing, not a measured board', () => {
    const card = readFileSync('docs/validation/boards/arduino-mega.md', 'utf8');
    expect(card).toContain('pinout drawing');
    expect(card).not.toMatch(/real D22 to D53 header is 2x18 rows with the odd number on the left/);
  });
  it('getBoardDefinition returns the same block', () => { expect(getBoardDefinition('arduino-mega').pins.length).toBe(b.pins.length); });
});
