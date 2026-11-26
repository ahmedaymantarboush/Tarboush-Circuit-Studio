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

Open collector, as the sheet: with `magnetPresent` the output pin is a resistor of 8.75 ohm to the part's GND (the sheet saturation 175 mV at 20 mA), without it 24 MOhm to GND (the sheet leakage under 1 uA at 24 V); so the pin pulls an external pull-up low or floats up to it. The output only acts while VCC to GND is 4.5 to 24 V (sheet). No gauss value, hysteresis (BOP/BRP), 25 mA continuous output current check or supply current. `ideal`.

## Test cases

- `src/__tests__/switchSensorCards.test.ts` - "A3144 pins VCC, GND, OUT in the order of the sheet (pin 1 VCC, 2 GND, 3 OUT); specs carry 4.5-24 V and BOP 70-350 G".
- `src/__tests__/switchSensorCards.test.ts` - "magnet present pulls OUT to 0 V (sheet: VOUT(SAT) 175 mV typ, 400 mV max at 20 mA)".
- `src/__tests__/switchSensorCards.test.ts` - "no magnet: OUT floats, with nothing attached it reads under 0.05 V (pull-up behaviour is in sensorPower.test.ts)".
- `src/__tests__/switchSensorCards.test.ts` - "Hall switch without a magnet floats (open collector): with a 10 kohm load to ground it reads about 0 V".
- `src/__tests__/sensorPower.test.ts` - open collector at 5 V with a 10 kohm pull-up (magnet reads under 0.02 V, no magnet 5 V, 3.3 V pull-up reads 3.3 V), and "powered below 4.5 V the output does not switch".

## Known limits

- Saturation is a fixed 8.75 ohm, so a load over the 20 mA test point reads a higher drop than the sheet 400 mV max would allow. The sheet says the output sinks up to 25 mA continuous (20 mA is only the VOUT(SAT) test condition); that 25 mA limit is not checked.
- No field strength, no hysteresis, no supply current.
- Outside 4.5 to 24 V the output floats and the warning `sensor-unpowered-<id>` is raised.
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
