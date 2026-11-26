# Validation card: WS2812B NeoPixel (single LED)

## Part

- Catalog kind: `neopixel-single`
- Manufacturer and part number: WorldSemi WS2812B intelligent control LED (5050), one pixel.
- Package / dimensions source: WS2812B datasheet, page 3, pin configuration: 1 VDD, 2 DOUT, 3 VSS, 4 DIN. The catalog part has all four: VCC, DIN, GND and DOUT.

## Accuracy label

`ideal`

## Sources

- WS2812B datasheet, Adafruit mirror, https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Same path as the ring (docs/validation/neopixel-ring-16.md): the Adafruit_NeoPixel object publishes its pixel array to every `neopixel-*` part on `show()`. The single part displays the first pixel. The catalog default `count` is 1, so a sketch with a one-pixel strip gets a one-element array.

Supply draw in `spiceSolver.ts` is `(r + g + b) / 255 * 20` mA per pixel, a catalog assumption (the datasheet pages opened give no current figure).

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "neopixel-ring-16 and neopixel-single: show() publishes the library pixels to every neopixel part".
- `src/__tests__/neopixelApi.test.ts` - "the pixel array has the constructor count: 1 for a single pixel, 24 for a 24-LED strip".
- `src/__tests__/pinouts.test.ts` - "neopixel-ring-16 has VCC, DIN, GND and 16 pixels; neopixel-single adds DOUT on the other side and has 1 pixel (WS2812B pin table)".

## Known limits

- No DIN wiring check and no chaining: DOUT is a pin only, a second pixel wired to it does not receive data from the first.
- No timing, white channel or supply check (`setBrightness` and the colour helpers raise a Sim notice, as on the ring). The 20 mA per channel model is an assumption.

## Status

draft, reviewer: pending QA, date: 2026-11-26
