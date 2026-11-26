# Validation card: 5V Push-Pull Solenoid

## Part

- Catalog kind: `solenoid-5v`
- Manufacturer and part number: generic 5 V solenoid (catalog part number SOL-5V). The catalog links an Adafruit product page; no page of it was opened for this card.
- Package / dimensions source: none.

## Accuracy label

`ideal`

## Sources

- No external document. The model is a fixed resistor, stated below. No datasheet value is used.

## Model

The part uses the `dc-motor` behavior: a fixed 24 ohm resistor between A and B (`DC_MOTOR_R_OHM` in `src/simulation/spiceSolver.ts`). 24 ohm is a stand-in, not a datasheet value, so the current at 5 V (208 mA) is not the real part's current. The reported supply current is the solved V/R. The solenoid reports no rpm and no plunger position.

## Test cases

- `src/__tests__/motorTelemetry.test.ts` - "solenoid at 12 V reports 500 mA, not a made-up 25 mA per volt".
- `src/__tests__/motorTelemetry.test.ts` - "motor gets an illustrative rpm only; solenoid gets no rpm at all".

## Known limits

- The catalog shows Force 0.8 N and Supply 5V. Neither is modelled or verified. No overvoltage fault is raised: at 12 V it simply draws 500 mA.
- No coil inductance, no force, no flyback spike.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
