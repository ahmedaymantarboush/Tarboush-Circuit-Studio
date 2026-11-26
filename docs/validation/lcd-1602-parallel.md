# Validation card: HD44780 16x2 Character LCD (parallel, 4-bit)

## Part

- Catalog kind: `lcd-1602-parallel`
- Manufacturer and part number: Hitachi HD44780U controller, 16 characters x 2 lines.
- Package / dimensions source: HD44780U datasheet (SparkFun mirror), page 8 Pin Functions: RS, R/W, E, DB0 to DB7 with DB4 to DB7 used alone in 4-bit operation. The catalog header has VSS, VDD, RS, EN and D4 to D7.

## Accuracy label

`ideal`

## Sources

- HD44780U (LCD-II) datasheet, SparkFun mirror, https://www.sparkfun.com/datasheets/LCD/HD44780.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

The LiquidCrystal library object forwards `begin`, `clear`, `setCursor` and `print` straight to a text buffer (`peripheralState.lcdLines`) sized from the part's `rows` and `cols`. Every `lcd-*` part in the project gets the same text. No RS or EN strobe, no 4-bit nibble and no HD44780 instruction byte exists in the simulation.

Datasheet figures for reference (not modelled): supply 2.7 to 5.5 V (page 1); 4-bit interface sends the high nibble then the low nibble on DB4 to DB7 and the busy flag must be checked after two transfers (page 16). The catalog 25 mA supply draw is a module assumption (backlight included); the datasheet pages opened give no module current.

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "lcd-1602-parallel and lcd-2004-i2c: LiquidCrystal print lands at the cursor in each part buffer (16x2 and 20x4)".
- `src/__tests__/pinouts.test.ts` - "lcd-1602-parallel: HD44780 4-bit interface VSS VDD RS EN D4-D7 (DB0-DB3 unused in 4-bit operation), 16x2".

## Known limits

- The library pins are not matched to the part: with RS, EN or D4 to D7 unwired or on other pins the text still appears.
- No R/W, contrast, backlight, DB0 to DB3 or 8-bit mode pins on the part; no custom characters, cursor blink, display shift or CGRAM; no busy flag or instruction timing.
- No supply range check. Text outside the buffer is dropped, not wrapped as on the DDRAM.

## Status

draft, reviewer: pending QA, date: 2026-11-26
