# Validation card: Photoresistor (GL5528 LDR)

## Part

- Catalog kind: `ldr`
- Manufacturer and part number: GL5528 CdS photoconductive cell (catalog part number LDR-GL5528)
- Package / dimensions source: none. A two-pin symbol (1, 2); the sheet outline (5.1 mm disc) is not drawn to scale.

## Accuracy label

`generic-model`

## Sources

- GL5528 sheet (SparkFun SEN-09088), https://cdn.sparkfun.com/datasheets/Sensors/LightImaging/SEN-09088.pdf (the single page opened and read as an image): light resistance 8 to 20 kohm at 10 lux, dark resistance 1.0 Mohm min, gamma 0.7 between 100 and 10 lux, 100 mW, 150 V max, -30 to +70 C. Listed in `docs/ledgers/sources.json`.

## Model

R = R10 x (10 / lux)^gamma, capped at the sheet dark resistance 1 Mohm, and exactly 1 Mohm at 0 lux. R10 = 14 kohm is an ASSUMPTION: the sheet gives a band 8 to 20 kohm, so I used its midpoint (props `ldrR10Ohm`, `ldrGamma`). gamma 0.7 is the sheet value. The old model was 500000 / lux^0.75 with a floor of 1 lux: it read about 89 kohm at 10 lux, far outside the sheet band, and the catalog text said 200 kohm dark and 500 ohm bright, neither on the sheet. The solver (`spiceSolver.ts`) and the model kernel (`models/registry.ts`, `ldr-lux`) now share one function `ldrResistance`.

## Test cases

- `src/__tests__/ldrCard.test.ts` - "at 10 lux the solved circuit reads inside the sheet band 8 to 20 kohm".
- `src/__tests__/ldrCard.test.ts` - "gamma between 10 and 100 lux is 0.7 (the sheet value, error +-0.1)".
- `src/__tests__/ldrCard.test.ts` - "in the dark (0 lux) the resistance is at least 1 Mohm and never above it by an unbounded amount".
- `src/__tests__/ldrCard.test.ts` - "resistance falls monotonically with light and is continuous at 1 lux".
- `src/__tests__/ldrCard.test.ts` - "very low light is capped at the sheet dark resistance 1 Mohm, not extrapolated above it".
- `src/__tests__/ldrCard.test.ts` - "the ldr-lux model source with no props uses R10 14 kohm and gamma 0.7: 14 kohm at 10 lux, about 2.79 kohm at 100 lux".
- `src/__tests__/ldrCard.test.ts` - "specs: 8 to 20 kohm at 10 lux, 1 Mohm min dark, 100 mW, 150 V; slider reaches 0 lux; props carry R10 and gamma".

## Known limits

- One point inside the 8 to 20 kohm unit-to-unit spread is modelled; a real cell can be 40 percent below or above it. Set `ldrR10Ohm` for a specific cell.
- Between 1 and 10 lux the sheet band is wide (about 30 to 130 kohm at 1 lux, read off the plot); the model gives about 70 kohm at 1 lux, inside it. The power law is the sheet gamma between 10 and 100 lux, extended outside that range.
- No response time, no memory (light history), no temperature effect, no 100 mW or 150 V limit check.
- The catalog prop `resistance` 10000 is unused by this part.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
