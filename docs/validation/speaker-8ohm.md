# Validation card: 8 ohm Micro Speaker (CMS-15118D-SP)

## Part

- Catalog kind: `speaker-8ohm`
- Manufacturer and part number: Same Sky (formerly CUI Devices) CMS-15118D-SP (the catalog said SPK-8R-05W, 0.5 W, linked to a dead cuidevices.com sheet; no sheet backs 0.5 W, so the part follows a sheet that opens)
- Package / dimensions source: none. A two-pin symbol (+, -); the sheet's 15 x 11 x 3 mm body is not drawn to scale. Polarity per the sheet: the cone moves forward with positive DC current into "+".

## Accuracy label

`generic-model`

## Sources

- Same Sky CMS-15118D-SP datasheet (dated 02/07/2025), https://www.sameskydevices.com/product/resource/cms-15118d-sp.pdf (page 1 opened and read as an image): impedance 8 ohm typ (6.8 to 9.2) at 2.0 kHz, input power 0.7 W typ and 1.0 W max, Fo 500 Hz typ at 1.0 V. Listed in `docs/ledgers/sources.json`.

## Model

A fixed resistor of 8 ohm (`impedanceOhm`), the sheet's typical impedance at 2 kHz. The old model stamped 180 ohm for every buzzer-type part including this one (5 V across it read 4.79 V with a series 8 ohm resistor instead of 2.5 V) and added a flat 12 mA to the total. The solved current is now V / 8 ohm, reported as `currentMa` and counted in the total. A warning appears when the instantaneous power V squared over 8 ohm exceeds 1.0 W (`maxPowerW`, the sheet maximum); the text says the sheet figure is for filtered noise at 60 s on and 120 s off, that heating and duty cycle are not modelled, and that PWM averages lower.

## Test cases

- `src/__tests__/speakerCard.test.ts` - "the coil is 8 ohm: 5 V through an 8 ohm resistor puts 2.5 V across it, not the 180 ohm of the old model".
- `src/__tests__/speakerCard.test.ts` - "at 0.78 W (2.5 V across 8 ohm) there is no power warning: it is above the 0.7 W typ but under the 1.0 W max".
- `src/__tests__/speakerCard.test.ts` - "5 V straight across the coil (3.1 W) raises a warning that names 3.1 W and the 1.0 W maximum".
- `src/__tests__/speakerCard.test.ts` - "the 1.0 W maximum is the line: 0.95 W (6.5 ohm in series) is quiet, 1.02 W (6 ohm in series) warns".
- `src/__tests__/speakerCard.test.ts` - "the coil current is V over 8 ohm and counts in the total: 5 V across it reports 625 mA".
- `src/__tests__/speakerCard.test.ts` - "specs and link: CMS-15118D-SP, 8 ohm (6.8 to 9.2), 0.7 W typ and 1.0 W max, Fo 500 Hz, Same Sky sheet".

## Known limits

- A pure resistance. A real coil is inductive and its impedance rises with frequency (8 ohm is the figure at 2 kHz); there is no resonance at Fo, no frequency response and no sound output.
- The 6.8 to 9.2 ohm tolerance is not modelled. The power warning is on the instantaneous value, so a fast PWM wave that swings above 1.0 W at its peaks warns even when the average is lower.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
