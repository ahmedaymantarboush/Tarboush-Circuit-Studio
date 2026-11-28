# Validation card: SSD1306 OLED 0.96" 128x64 (I2C)

## Part

- Catalog kind: `oled-ssd1306-i2c`
- Manufacturer and part number: Solomon Systech SSD1306 OLED controller on the common 4-pin 0.96" I2C module (128x64 monochrome).
- Package / dimensions source: module silkscreen GND VCC SCL SDA (module convention, not defined by the controller datasheet); controller details from the SSD1306 datasheet (Adafruit mirror).

## Accuracy label

`generic-model`

## Sources

- SSD1306 128 x 64 Dot Matrix OLED/PLED Segment/Common Driver with Controller, Solomon Systech, https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Register-level I2C display controller in `src/simulation/devices/i2c.ts` (class `Ssd1306`, a subclass of the SH1106 class with 128 columns, no column offset and range commands on). Datasheet behaviour used:

- 128 x 64 resolution (Features): 128 columns, 8 pages of 8 rows; the module needs no hidden columns (unlike the SH1106's 132).
- I2C slave address from the SA0 pin: 0111100 (0x3C) with SA0 low, 0111101 (0x3D) with SA0 high (I2C interface section). The catalog part sits at 0x3C.
- Control byte selects command or data stream. Commands modelled: memory addressing mode (20h, horizontal and page), column and page range (21h, 22h), page start (B0h-B7h), column nibbles, contrast (81h), entire display on (A4h/A5h), normal and inverse display (A6h/A7h), display off and on (AEh/AFh), segment remap and COM scan direction.
- Supply: logic VDD 1.65 V to 3.3 V and panel VCC 7 V to 15 V (Features). Modules carry a charge pump and regulator, so a 3.3 V to 5 V module rail is a module assumption. The 2.5 V attach threshold is a repo constant (MIN_VDD) shared with the SH1106, not a datasheet value.

## Test cases

- `src/__tests__/i2c.test.ts` - "SSD1306 controller: horizontal addressing wraps columns then pages".
- `src/__tests__/i2c.test.ts` - "oled-ssd1306-i2c: text, shapes and corner pixels land on the right pixels": Adafruit_SSD1306 library through Wire into the controller; the 'H' glyph stems, a rectangle outline, a filled circle and corner pixel (127,63) land on the right pixels.
- `src/__tests__/i2c.test.ts` - "SH1106 / SSD1306 begin() fails when the display is not wired or powered".
- `src/__tests__/pinouts.test.ts` - "oled-ssd1306-i2c: module header GND VCC SCL SDA at 0x3C".

## Known limits

- Supply loss: the model retains its configuration registers when the supply drops and returns (powered() only gates the bus), so the real part's power-on reset is not modelled. Ledger entry `i2c-models-keep-state-across-supply-loss`.
- No SPI or 8-bit parallel interface, no scrolling commands, no charge-pump timing, no panel contrast or burn-in modelling; contrast is stored but does not change the drawn pixels.
- A 128x32 or 64x32 panel is a different catalog entry or unsupported; only the 128x64 layout is modelled.
- SA0 is not wired in the catalog part: the address is fixed at 0x3C unless the part property is changed.

## Status

draft, reviewer: pending QA, date: 2026-11-26
