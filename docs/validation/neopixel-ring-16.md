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

The Adafruit_NeoPixel object holds one RGB triple per pixel, sized from the constructor count (1 to 4096). `Color(r, g, b[, w])` packs 0xWWRRGGBB as an unsigned value, `setPixelColor(n, packed)` and `setPixelColor(n, r, g, b[, w])` store the same pixel (the white byte is dropped: these are RGB parts), the index and the `fill` arguments are 16-bit, `fill(c, first, count)` treats count 0 as to the end and clips at the end of the strip, `getPixelColor`, `numPixels`, `clear` and `begin` work as documented, and `show()` publishes the array to `peripheralState.neopixels` for every `neopixel-*` part in the project. `setBrightness`, `ColorHSV`, `gamma8`, `gamma32`, `rainbow` and any other method are not implemented: each raises a notice on the `Sim` bus (`Adafruit_NeoPixel.<name>() is not implemented in the simulator`) and does nothing. They were left out on purpose: Adafruit_NeoPixel is LGPL-3.0 (see docs/ledgers/sources.json, idea-reference-only) and the exact arithmetic of those functions cannot be written without translating its code. The 800 kHz one-wire protocol is not simulated. The catalog default `count` is 16.

Supply draw in `spiceSolver.ts` is `(r + g + b) / 255 * 20` mA per pixel. The 20 mA per colour channel is a catalog assumption; see docs/validation/neopixel-strip-8.md for the datasheet figures (not modelled).

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "neopixel-ring-16 and neopixel-single: show() publishes the library pixels to every neopixel part".
- `src/__tests__/neopixelApi.test.ts` - "Color(r,g,b,w) puts white in the top byte as an unsigned value", "setPixelColor(n, packed) keeps only the low 24 bits of RGB...", "setPixelColor ignores an index past the end and a negative one...", "fill(c, first, count)...", "getPixelColor returns the packed colour of a pixel, 0 out of range", and the `it.each` "is not implemented and says so on the Sim bus, naming the call" for setBrightness, ColorHSV, gamma32, rainbow and updateLength.
- `src/__tests__/pinouts.test.ts` - "neopixel-ring-16 has VCC, DIN, GND and 16 pixels; neopixel-single adds DOUT on the other side and has 1 pixel (WS2812B pin table)".

## Known limits

- No DIN wiring check: any `show()` colours every NeoPixel part, whatever pin the strip object was given.
- One shared pixel array per sketch: two rings driven by two library objects both show the last array published.
- No brightness scaling, colour helpers (ColorHSV, gamma) or rainbow: a sketch that uses them gets the Sim notice and unscaled colours. No timing, colour order (the library handles GRB internally), white channel (RGBW) or supply check.
- No ring geometry beyond the part's drawing; the 20 mA per channel current model is an assumption.

## Status

draft, reviewer: pending QA, date: 2026-11-26
