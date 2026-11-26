# Validation card: WS2812B NeoPixel Stick (8 LEDs)

## Part

- Catalog kind: `neopixel-strip-8`
- Manufacturer and part number: WorldSemi WS2812B intelligent control LED (5050 package), eight pixels on one stick module.
- Package / dimensions source: WS2812B datasheet, page 3, pin configuration and function: 1 VDD, 2 DOUT, 3 VSS, 4 DIN. The stick module's own header is not in the datasheet.

## Accuracy label

`ideal`

## Sources

- WS2812B datasheet, Adafruit mirror, https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

- The Adafruit_NeoPixel library object holds one colour per pixel; `show()` publishes the array to `peripheralState.neopixels` for every `neopixel-*` part in the project, regardless of the DIN wiring.
- The 800 kHz one-wire protocol is not simulated.
- Supply draw in `spiceSolver.ts`: for each pixel, `(r + g + b) / 255 * 20` mA. The 20 mA per colour channel is a catalog assumption; the datasheet has no current figure (page 4 gives luminous intensity and forward voltage only).

Datasheet figures for reference (not modelled): supply 3.5 to 5.3 V absolute maximum (page 4); input high 0.7 VDD, low 0.3 VDD (page 4); data rate 800 kbps, bit period 1.25 us +-600 ns with T0H 0.4 us, T1H 0.8 us, T0L 0.85 us, T1L 0.45 us, each +-150 ns, reset above 50 us (page 4); 24 bits per pixel sent in G, R, B order, high bit first (page 5).

## Test cases

- `src/__tests__/pinouts.test.ts` - "neopixel-strip-8 pins" (added with this card).
- `src/__tests__/golden/circuits.test.ts` - "golden: WS2812B supply current": strip-8 draws 8 mA dark and 488 mA all full white in the solver.

## Known limits

- No DIN wiring check: any `show()` colours every NeoPixel part.
- No timing check: a sketch that drives the wrong pin, speed or colour order is not detected; the library handles GRB internally.
- Pixel chaining via DOUT is not modelled; the stick is eight independent display cells.
- No voltage check against 3.5 to 5.3 V, no LED brightness nonlinearity, no colour mixing accuracy, no white channel. Brightness, ColorHSV, gamma and rainbow are not implemented (Sim notice), see docs/validation/neopixel-ring-16.md.
- The 20 mA per channel current model is an assumption.

## Status

draft, reviewer: pending QA, date: 2026-11-26
