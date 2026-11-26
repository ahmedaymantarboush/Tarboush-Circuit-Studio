# Validation card: SSD1680 E-Paper Display Module

## Part

- Catalog kind: `epaper-ssd1680`
- Manufacturer and part number: Solomon Systech SSD1680 e-paper controller module.
- Package / dimensions source: SSD1680 datasheet (Adafruit mirror), page 8 pin description: SCL, SDA, CS#, D/C#, RES#, BUSY, BS1. The catalog header has VCC, GND, MOSI, SCK, CS, DC and leaves out RES and BUSY.

## Accuracy label

`visual-only`

## Sources

- SSD1680 datasheet (Solomon Systech, Adafruit mirror), https://cdn-learn.adafruit.com/assets/assets/000/097/631/original/SSD1680_Datasheet.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

None. The catalog part has the behavior name `oled-ssd1306`, but the OLED path draws only through an I2C SSD1306 or SH1106 device: `Adafruit_SSD1306.begin()` probes the I2C bus and fails for this part, and no e-paper library (GxEPD2 or similar) exists in the interpreter. No text or frame ever reaches the part. The classifier marks it visual (`NO_FIRMWARE_PATH` in `src/catalog/partCoverage.ts`).

Datasheet figures for reference (not modelled): 176 source outputs and 296 gate outputs, so up to 176 x 296 (page 1 and page 5); mono black and white and mono red planes of 176 x 296 bits; 4-wire or 3-wire SPI selected by BS1 (low is 4-wire), maximum write speed 20 MHz (page 8 and page 10).

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "epaper-ssd1680 is classified visual".
- `src/__tests__/pinouts.test.ts` - "epaper-ssd1680: VCC GND MOSI SCK CS DC; the controller also has RES# and BUSY, which the catalog part leaves out".

## Known limits

- No display behaviour at all: no SPI command decoding, no RAM, no refresh, no BUSY line.
- The pin list is incomplete against the controller (no RES, no BUSY, no BS1 setting), so a real wiring with those pins cannot be drawn.
- Panel size is not set from the datasheet resolution.

## Status

draft, reviewer: pending QA, date: 2026-11-26
