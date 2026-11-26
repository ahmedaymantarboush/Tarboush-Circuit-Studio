// ULN2003A pinout against TI SLRS027T table 4-1 (16-pin PDIP/SOIC): 1B-7B = pins 1-7, E = 8, COM = 9, 7C-1C = pins 10-16 (1C is pin 16).
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'uln2003a')!;
const num = (id: string) => Number(part.pins.find((p) => p.id === id)!.label.split(' ')[0]);

describe('ULN2003A pin numbers match the TI sheet', () => {
  it('inputs IN1..IN7 are pins 1..7 and ground (E) is pin 8', () => {
    for (let i = 1; i <= 7; i++) expect(num(`IN${i}`)).toBe(i);
    expect(num('GND')).toBe(8);
  });
  it('COM is pin 9 and OUT7..OUT1 are pins 10..16 (OUT1 = 1C = pin 16, opposite its input)', () => {
    expect(num('COM')).toBe(9);
    for (let i = 1; i <= 7; i++) expect(num(`OUT${i}`)).toBe(17 - i);
  });
  it('the output sits on the right, across from its input row: OUT1 is at the top of the right side, COM at the bottom', () => {
    const right = part.pins.filter((p) => p.side === 'right').sort((a, b) => a.offset - b.offset).map((p) => p.id);
    expect(right).toEqual(['OUT1', 'OUT2', 'OUT3', 'OUT4', 'OUT5', 'OUT6', 'OUT7', 'COM']);
  });
  it('the catalog specs carry the sheet absolute maximum (500 mA peak, 50 V) and the VCE(sat) and clamp points the model is fitted to', () => {
    expect(part.specs).toMatchObject({ Channels: '7', IcPerCh: '500 mA peak', VceMax: '50V', VceSat: '1.0 V typ at 200 mA', ClampVf: '1.7 V typ at 350 mA' });
  });
});
