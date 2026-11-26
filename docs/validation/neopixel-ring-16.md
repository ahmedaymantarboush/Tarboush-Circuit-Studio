# Validation card: WS2812B NeoPixel Ring (16 LEDs)

## Part

- Catalog kind: `neopixel-ring-16`
- Manufacturer and part number: WorldSemi WS2812B intelligent control LED (5050), sixteen pixels in a ring.
- Package / dimensions source: WS2812B datasheet, page 3, pin configuration: 1 VDD, 2 DOUT, 3 VSS, 4 DIN. The ring has VCC, DIN and GND only (no DOUT pin on the catalog part).

## Accuracy label

`ideal`

## Sources

- WS2812B datasheet, Adafruit mirror, https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

The Adafruit_NeoPixel object holds one RGB triple per pixel, sized from the constructor count. `Color(r, g, b)` packs 0x00RRGGBB, `setPixelColor(n, packed)` and `setPixelColor(n, r, g, b)` store the same pixel, `fill`, `clear` and `numPixels` work as in the library, and `show()` publishes the array to `peripheralState.neopixels` for every `neopixel-*` part in the project. The 800 kHz one-wire protocol is not simulated. The catalog default `count` is 16.

Supply draw in `spiceSolver.ts` is `(r + g + b) / 255 * 20` mA per pixel. The 20 mA per colour channel is a catalog assumption; see docs/validation/neopixel-strip-8.md for the datasheet figures (not modelled).

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "neopixel-ring-16 and neopixel-single: show() publishes the library pixels to every neopixel part".
- `src/__tests__/neopixelApi.test.ts` - "Color() packs 0x00RRGGBB like the library", "setPixelColor(n, packed) and setPixelColor(n, r, g, b) give the same pixel", "fill(packed) sets every pixel and clear() blanks them", "the pixel array has the constructor count: 1 for a single pixel, 24 for a 24-LED strip".
- `src/__tests__/pinouts.test.ts` - "neopixel-ring-16 has VCC, DIN, GND and 16 pixels; neopixel-single adds DOUT on the other side and has 1 pixel (WS2812B pin table)".

## Known limits

- No DIN wiring check: any `show()` colours every NeoPixel part, whatever pin the strip object was given.
- One shared pixel array per sketch: two rings driven by two library objects both show the last array published.
- No timing, colour order (the library handles GRB internally), `setBrightness` scaling, white channel (RGBW) or supply check.
- No ring geometry beyond the part's drawing; the 20 mA per channel current model is an assumption.

## Status

draft, reviewer: pending QA, date: 2026-11-26
