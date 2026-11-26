# Validation card: ILI9341 2.4 inch SPI TFT

## Part

- Catalog kind: `tft-ili9341`
- Manufacturer and part number: ILI9341 a-Si TFT LCD single chip driver (240 RGB x 320, 262K colours) on a 2.4 inch SPI module.
- Package / dimensions source: ILI9341 datasheet, page 7 general description (240RGB x 320, 262,144 colours). The module header (VCC, GND, CS, RESET, DC/RS, MOSI, SCK, MISO) is a breakout convention, not a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- ILI9341 datasheet, Adafruit mirror, https://cdn-shop.adafruit.com/datasheets/ILI9341.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Symbol and pins only. Nothing in the simulator reads the SPI pins, DC, RESET or CS, so a sketch that draws to the TFT shows nothing and the part draws no modelled current. No ILI9341 command, framebuffer or colour path exists.

Datasheet figures for reference (not modelled): 240 RGB x 320 resolution and 262,144 colours (page 7).

## Test cases

- `src/__tests__/pinouts.test.ts` - "tft-ili9341 module header" (added with this card); it records the pin ids only.

## Known limits

- No electrical or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.
- The weather-station sample places the part for layout; its firmware does not drive it.

## Status

draft, reviewer: pending QA, date: 2026-11-26
