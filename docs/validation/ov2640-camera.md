# Validation card: OV2640 Camera Module (2.54 mm breakout)

## Part

- Catalog kind: `ov2640-camera`
- Manufacturer and part number: OmniVision OV2640 sensor on an Arducam-style 2.54 mm breakout board
- Package / dimensions source: Arducam product page pin table (20 header pins). Body size on screen is a drawing, not to scale.

## Accuracy label

`visual-only`

## Sources

- Arducam 2MP OV2640 camera module page (20-pin table), https://www.arducam.com/blog/product/2mp-ov2640-camera-module/, vendor product page, accessed 2026-11-26. Also listed in docs/ledgers/sources.json.
- Pin list cross-checked in the Simulation team note docs/notes/module-variants-pinout.md (branch p0/component-audit).

## Model

None. The part has pins and drawings only. It draws no current, answers no bus, and produces no frames.

## Test cases

- src/__tests__/ov2640Part.test.ts: the 20 pin ids, pins inside the body, the part is labelled visual-only, shows in the picker, real and diagram art draw every pin label inside the part, and the diagram uses theme colours.

## Known limits

No electrical behaviour at all. The pin list is the 20-pin breakout only; the 24-pin FPC form used on ESP32-CAM boards is not drawn. The source table numbers the data pins 9 to 16 but names ten data signals (DOUT9 to DOUT0); this part uses ten data pins plus RST and PWDN, which gives 20.

## Status

draft, reviewer: pending, date: 2026-11-26
