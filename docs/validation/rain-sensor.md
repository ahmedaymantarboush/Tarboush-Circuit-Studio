# Validation card: Rain Drop Detection Module (YL-83)

## Part

- Catalog kind: `rain-sensor`
- Manufacturer and part number: generic YL-83 style module (catalog part number YL-83); no manufacturer sheet.
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, GND, DO, AO, the order listed on the components101 page (opened, text read).

## Accuracy label

`ideal`

## Sources

- components101 rain drop sensor module page, https://components101.com/sensors/rain-drop-sensor-module (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): pins VCC, GND, D0, A0; working voltage 5 V; LM393 comparator with over 15 mA drive; potentiometer sets sensitivity. It gives no wetness curve and does not say which DO level means rain.

## Model

AO is an ideal voltage source of 3.3 V - 3.0 V x wetness (wetness 0 to 1 from the `wetnessPct` slider), so a dry board reads 3.3 V and a wet one 0.3 V. DO is 0 V when wetness is 50 percent or more and 3.3 V otherwise. **The curve, the 50 percent threshold and the DO polarity are illustrative and unverified**: the page has no numbers for them, and real modules differ. Outputs are on only while VCC to GND is 3.0 to 5.5 V (an assumed range; the page says 5 V, the catalog says 3.3 to 5 V). `ideal`.

## Test cases

- `src/__tests__/sensorPower.test.ts` - "rain: AO = 3.3 V - 3.0 V x wetness; DO low at 50 percent and above".
- `src/__tests__/sensorPower.test.ts` - "each of the three has no output with VCC unconnected".
- `src/__tests__/sensorPower.test.ts` - "rain-sensor and sound-sensor pins: pin order matches the opened page for rain, KY-037 order unverified".

## Known limits

- All output levels, the threshold and the DO polarity are illustrative, not from a sheet.
- The potentiometer sensitivity is not modelled (the threshold is fixed at 50 percent).
- No supply current, no response time, no corrosion or drying behaviour.
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
