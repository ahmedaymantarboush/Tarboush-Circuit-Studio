// Test-gap branch (QA2 note on the Thing Plus RP2040 review): the 5 V tolerance flag of every audited board was not asserted, so flipping it survived.
// Operating voltage and the flag are catalog values; where a card states the rule (Due, Zero, XIAO SAMD21, Feather RP2040, Pro Micro), the card says the same.
// UNVERIFIED: the cards of the XIAO ESP32 boards, XIAO RP2040, Nano ESP32, Feather M0, Feather M4, Metro M4, Metro ESP32-S3 and Thing Plus RP2040 do not state the 5 V rule in words; this test pins the catalog value only.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const LOW_3V3 = ['xiao-esp32c3', 'xiao-esp32-s3', 'xiao-esp32-c6', 'xiao-rp2040', 'xiao-samd21', 'arduino-nano-esp32', 'arduino-due', 'arduino-zero',
  'feather-m0', 'feather-m4', 'metro-m4', 'metro-esp32-s3', 'feather-rp2040', 'thing-plus-rp2040', 'sparkfun-pro-micro-3v3'];
const def = (k: string): any => MCU_CATALOG.find((b) => b.kind === k)!;

describe('5 V tolerance of the audited boards', () => {
  for (const k of LOW_3V3) {
    it(`${k}: 3.3 V logic, not 5 V tolerant by default, and no pad is flagged tolerant`, () => {
      expect(def(k), k).toBeDefined();
      expect([def(k).operatingVoltage, def(k).fiveVoltTolerantDefault]).toEqual([3.3, false]);
      expect(def(k).pins.filter((p: any) => p.fiveVoltTolerant).map((p: any) => p.id)).toEqual([]);
    });
  }
  it('sparkfun-pro-micro-5v: 5 V logic, tolerant by default', () => {
    expect([def('sparkfun-pro-micro-5v').operatingVoltage, def('sparkfun-pro-micro-5v').fiveVoltTolerantDefault]).toEqual([5, true]);
  });
});
