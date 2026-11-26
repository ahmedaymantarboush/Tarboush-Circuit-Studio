# Validation card: SSD1306 128x64 OLED (SPI module)

## Part

- Catalog kind: `oled-ssd1306-spi`
- Manufacturer and part number: Solomon Systech SSD1306, 128 x 64, 4-wire SPI module.
- Package / dimensions source: SSD1306 datasheet (Adafruit mirror), page 17 section 8.1.3: in 4-wire SPI mode D0 is SCLK and D1 is SDIN, with D/C#, CS# and RES#. The catalog header is GND, VCC, SCK, MOSI, RES, DC, CS.

## Accuracy label

`visual-only`

## Sources

- SSD1306 datasheet (Solomon Systech, Adafruit mirror), https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

None. The I2C SSD1306 has a register-level model (docs/validation/oled-ssd1306-i2c.md). The SPI part has no SPI device: `Adafruit_SSD1306.begin()` on the SPI constructor probes the I2C bus, gets no answer and returns false, so nothing is drawn. The classifier marks the part visual (`NO_FIRMWARE_PATH` in `src/catalog/partCoverage.ts`).

Datasheet figures for reference (not modelled): 128 x 64 dot matrix (page 1); interface selected by BS0 and BS1, 4-wire SPI has BS0 low and BS1 low (page 10); logic supply 1.65 to 3.3 V (page 6).

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "oled-ssd1306-spi: Adafruit_SSD1306 begin() on the SPI constructor returns false and nothing is drawn".
- `src/__tests__/firmwareParts.test.ts` - "oled-ssd1306-spi is classified visual".
- `src/__tests__/pinouts.test.ts` - "oled-ssd1306-spi: 4-wire SPI header GND VCC SCK(D0) MOSI(D1) RES DC CS (SSD1306 sheet, 4-wire SPI)".

## Known limits

- No SPI transport: no command decoding, no frame, no pixels.
- The same controller on I2C works; this part does not share that model.
- No supply, reset or wiring check.

## Status

draft, reviewer: pending QA, date: 2026-11-26
