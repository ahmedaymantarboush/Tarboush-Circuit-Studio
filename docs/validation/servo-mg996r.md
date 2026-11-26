# Validation card: MG996R High-Torque Metal-Gear Servo

## Part

- Catalog kind: `servo-mg996r`
- Manufacturer and part number: Tower Pro MG996R.
- Package / dimensions source: MG996R datasheet (electronicoscaldas mirror), page 1: 40.7 x 19.7 x 42.9 mm, 3-pin female connector. The sheet does not name the pins; the catalog uses SIG, VCC, GND.

## Accuracy label

`ideal`

## Sources

- MG996R High Torque Metal Gear Dual Ball Bearing Servo datasheet, https://www.electronicoscaldas.com/datasheet/MG996R_Tower-Pro.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

The part is a display of a commanded angle, not a motor. Arduino `Servo.write(angle)` clamps to 0..180, drives the pin as PWM with duty angle / 180 and sets the angle on every `servo-*` part in the project (`peripheralState.servoAngles`), whatever its SIG wire goes to. The catalog default angle is 90.

Supply draw: `typicalCurrentMa` 250 mA is added to the circuit total. This catalog value is below the datasheet figure. The datasheet gives running current 500 to 900 mA at 6 V and stall current 2.5 A at 6 V (page 1), so the 250 mA figure is a light-load assumption, not a datasheet number.

Datasheet figures for reference (not modelled): rotation about 120 degrees, 60 each way (page 1); stall torque 9.4 kgf-cm at 4.8 V and 11 kgf-cm at 6 V; speed 0.17 s per 60 degrees at 4.8 V and 0.14 s at 6 V; operating voltage 4.8 to 7.2 V; dead band 5 us; temperature 0 to 55 C.

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "servo-mg996r: Servo.write sets the angle, clamped to 0..180": 120 stays 120, 300 clamps to 180, -5 clamps to 0.
- `src/__tests__/pinouts.test.ts` - "servo-mg996r: SIG, VCC, GND (3-pin servo connector)".

## Known limits

- No pulse-width decoding: a pulse train on SIG is not measured, only the library call.
- Angle range is 0 to 180 in the model; the datasheet gives about 120 degrees of travel.
- No travel time, torque, stall, load, dead band or supply range check; no wiring check on the library path (every servo in the project moves).
- The 250 mA draw is below the datasheet running current of 500 to 900 mA.

## Status

draft, reviewer: pending QA, date: 2026-11-26
