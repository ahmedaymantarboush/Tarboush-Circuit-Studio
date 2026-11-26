# Validation card: SG90 9 g Micro Servo

## Part

- Catalog kind: `servo-sg90`
- Manufacturer and part number: Tower Pro SG90 9 g micro servo (analog, 3-pole motor, plastic gears).
- Package / dimensions source: SG90 datasheet compilation (friendlywire mirror), page 1 specifications (about 22.2 x 11.8 x 31 mm) and page 2 (23.1 x 12.2 x 29.0 mm). The pages disagree by about 1 mm, so no dimension is claimed beyond the catalog symbol. Wires: Red = supply (+), Brown = supply (-), Orange = signal (page 2).

## Accuracy label

`ideal`

## Sources

- SG90 9 g micro servo datasheet compilation, friendlywire.com mirror, https://www.friendlywire.com/projects/ne555-servo-safe/SG90-datasheet.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json. The file bundles several vendors' SG90 pages that do not agree with each other.

## Model

The part is a display of a commanded angle, not a motor. Two paths set `peripheralState.servoAngles`:

- Arduino `Servo.write(angle)` clamps to 0..180 and sets the angle on every servo part in the project, whatever its SIG wire goes to.
- A servo whose SIG pin is wired to a board pin driven as PWM shows `round(duty * 180)` degrees. This is a linear duty-to-angle mapping chosen for the demo, not the datasheet pulse-width law.

Supply draw: `typicalCurrentMa` 90 mA is added to the circuit total when the part is on the supply net. The 90 mA is a catalog assumption; the datasheet pages opened give no current figure.

Datasheet figures for reference (not modelled): rotation about 180 degrees (page 1), pulse cycle about 20 ms and pulse width 500 to 2400 us (page 2), 1.5 ms is the middle position, operating speed 0.10 to 0.12 s per 60 degrees at 4.8 V, stall torque 1.2 to 1.8 kgf-cm at 4.8 V, operating voltage 4.0 to 7.2 V (range depends on the vendor page), dead band 7 to 10 us.

## Test cases

- `src/__tests__/pinouts.test.ts` - "servo-sg90: SIG, VCC, GND with the Orange/Red/Brown wire labels".
- `src/__tests__/interpreter.test.ts` exercises `Servo` objects in the interpreter; the `avr-uno-lcd-servo` sample uses the part.

## Known limits

- No pulse-width decoding: a 500 to 2400 us pulse train is not measured, only the library call or a PWM duty.
- No travel time (0.1 s per 60 degrees), no torque or stall, no load, no dead band, no supply-range check, no wiring check on the library path (every servo in the project moves).
- The datasheet compilation gives conflicting torque, speed, voltage and dimension figures; none are enforced.

## Status

draft, reviewer: pending QA, date: 2026-11-26
