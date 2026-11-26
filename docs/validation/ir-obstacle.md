# Validation card: IR Obstacle Avoidance Module

## Part

- Catalog kind: `ir-obstacle`
- Manufacturer and part number: FC-51 style IR proximity module (catalog part number FC-51)
- Package / dimensions source: none. A symbol; no outline is drawn.
- Pins in the catalog: VCC, GND, OUT. The page opened lists the pin names without a board order, so the order is unverified.

## Accuracy label

`ideal`

## Sources

- components101 IR sensor module page, https://components101.com/sensors/ir-sensor-module (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): pins VCC, GND, OUT; 5 VDC; range up to 20 cm and adjustable; 20 mA; LM358 comparator; output described as ACTIVE HIGH.

## Model

The `obstacle` toggle sets OUT to an ideal 0 V (obstacle) or 3.3 V (none): ACTIVE LOW. **The polarity is unverified**: the page opened says active high (an LM358 module), while many FC-51 boards use an LM393 and an active-low output. The model follows the common LM393 behaviour, which is not read from an opened page. `ideal`: a level from a toggle.

## Test cases

- `src/__tests__/switchSensorCards.test.ts` - "ir-obstacle specs: up to 20 cm, 5 V (page opened); no unsupported 38 kHz claim".
- `src/__tests__/switchSensorCards.test.ts` - "obstacle reads 0 V and no obstacle 3.3 V".

## Known limits

- Polarity conflict above: firmware written for an active-high board reads inverted.
- The old catalog text said 38 kHz modulated IR and a 2 to 30 cm range; neither is on the page, so both were removed.
- No range, no ambient light dependence, no supply current (the page gives 20 mA), no trimmer.
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
