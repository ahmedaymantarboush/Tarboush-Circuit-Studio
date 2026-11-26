# Validation card: A3144 Hall Effect Magnetic Sensor

## Part

- Catalog kind: `hall-sensor`
- Manufacturer and part number: Allegro A3144 (catalog part number A3144)
- Package / dimensions source: none. A symbol; no outline is drawn.
- Pins in the catalog: VCC (pin 1), GND (pin 2), OUT (pin 3), the order on the sheet block diagram.

## Accuracy label

`ideal`

## Sources

- Allegro A3141-A3144 sheet, https://www.allegromicro.com/-/media/files/datasheets/a3141-2-3-4-datasheet.ashx (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): 4.5 to 24 V supply, VOUT(SAT) 175 mV typ / 400 mV max at 20 mA, leakage under 1 uA typ, A3144 operate point 70 to 350 G, output low when the field exceeds the operate point.

## Model

The `magnetPresent` toggle sets OUT to an ideal 0 V (magnet) or 3.3 V (no magnet). `ideal`: a level from a toggle. No gauss value, hysteresis (BOP/BRP), saturation voltage (the sheet's 175 mV typ is modelled as 0 V) or supply dependence.

## Test cases

- `src/__tests__/switchSensorCards.test.ts` - "A3144 pins VCC, GND, OUT in the order of the sheet (pin 1 VCC, 2 GND, 3 OUT); specs carry 4.5-24 V and BOP 70-350 G".
- `src/__tests__/switchSensorCards.test.ts` - "magnet present pulls OUT to 0 V (sheet: VOUT(SAT) 175 mV typ, 400 mV max at 20 mA)".
- `src/__tests__/switchSensorCards.test.ts` - "no magnet reads 3.3 V (ideal source; the real output is open collector and floats without a pull-up: gap pinned below)".
- `src/__tests__/switchSensorCards.test.ts` - "Hall switch without a magnet should float (open collector), not drive 3.3 V (pinned as it.fails)".

## Known limits

- The real output is open collector: without a pull-up it floats. The model drives 3.3 V instead (pinned gap), so a 10 kohm load to ground still reads 3.3 V and a pull-up to 5 V is not seen as 5 V.
- Output saturation 175 mV typ (400 mV max) is modelled as 0 V.
- No field strength, no hysteresis, no 20 mA output current limit, no supply current, no VCC range.
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
