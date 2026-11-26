# Validation card: Linear Slide Potentiometer

## Part

- Catalog kind: `slide-potentiometer`
- Manufacturer and part number: Bourns PTL series slide potentiometer, 45 mm travel version (catalog part number POT-SLIDE-10K).
- Package / dimensions source: Bourns PTL datasheet. The catalog pins are VCC (end 1), SIG (wiper) and GND (end 3).

## Accuracy label

`ideal`

## Sources

- Bourns PTL datasheet, https://www.bourns.com/docs/Product-Datasheets/PTL.pdf (listed in `docs/ledgers/sources.json`). The electrical characteristics table was read.
- Values read: linear taper; tolerance +/-20 percent; at 45 mm travel residual resistance 20 ohm max and power rating 0.125 W (linear). The catalog showed no power; the spec text now carries 0.125 W.

## Model

Two resistors in the MNA matrix (`potentiometer` branch in `src/simulation/spiceSolver.ts`): VCC to SIG is total x (1 - position) and SIG to GND is total x position, with total from the `resistance` prop (default 10 kohm, floor 100 ohm). The knob position is clamped to 0.01 to 0.99, so the wiper always keeps 1 percent of the track to each end: at 10 kohm that is 100 ohm of residual. The division is exact: no tolerance, no taper error, no wiper noise, no temperature dependence.

## Test cases

- `src/__tests__/potCards.test.ts` - "mid position, unloaded: 2.5 V" (runs for both pot kinds).
- `src/__tests__/potCards.test.ts` - "position 0.25 and 0.8 follow pos x 5 V".
- `src/__tests__/potCards.test.ts` - "loaded with an equal resistor the wiper falls to 2.5 V x (R/2 || R) ratio: 10k pot at 0.5 into 10k gives 5 x 0.4 = 2.0 V".
- `src/__tests__/potCards.test.ts` - "a total resistance below 100 ohm is raised to 100 ohm: a 10 ohm pot at 0.5 into 100 ohm gives 2.0 V (not 1.67 V from a 200 ohm floor, not 3.0 V from 10 ohm)".
- `src/__tests__/potCards.test.ts` - "the wiper never reaches an end: position 0 gives 0.05 V and position 1 gives 4.95 V (the 1 percent clamp)".
- `src/__tests__/potCards.test.ts` - "PTL 45 mm travel power is 0.125 W".

## Known limits

- Tolerance is +/-20 percent on the sheet; the model is exact.
- The 1 percent clamp gives 100 ohm of residual at 10 kohm, ABOVE the sheet's 20 ohm maximum for 45 mm travel, so the simulated ends are further from the rails than a real slider's.
- Power and voltage limits are not checked and raise no fault.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
