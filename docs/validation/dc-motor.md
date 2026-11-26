# Validation card: Brushed DC Hobby Motor

## Part

- Catalog kind: `dc-motor`
- Manufacturer and part number: generic hobby motor (catalog part number MOT-130-DC). The catalog links a Pololu datasheet; no page of it was opened for this card.
- Package / dimensions source: none.

## Accuracy label

`ideal`

## Sources

- No external document. The model is a fixed resistor, stated below. No datasheet value is used.

## Model

A fixed 24 ohm resistor between A and B (`DC_MOTOR_R_OHM` in `src/simulation/spiceSolver.ts`). 24 ohm is a stand-in, not a datasheet value. The reported supply current is the same V/R, so telemetry and the solved circuit agree. The animation speed `rpmIllustrative` is a straight 1500 rpm per volt. It is not a motor model: no load, no back-EMF, no stall current, no inertia.

## Test cases

- `src/__tests__/motorTelemetry.test.ts` - "hobby motor at 5 V reports 5/24 A = 208 mA (matches the stamped 24 ohm)".
- `src/__tests__/motorTelemetry.test.ts` - "motor gets an illustrative rpm only; solenoid gets no rpm at all".

## Known limits

- The catalog shows Voltage 3V-6V and RPM 9000. Neither is modelled or verified. No overvoltage fault is raised.
- No inductive flyback: switching the motor off gives no voltage spike, so a missing flyback diode is not shown by the solver.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
