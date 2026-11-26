# Validation card: 1N4007 Rectifier Diode

## Part

- Catalog kind: `diode-1n4007`
- Manufacturer and part number: Vishay General Semiconductor 1N4007 (doc 88503, the 1N4001 to 1N4007 datasheet), DO-41 axial.
- Package / dimensions source: same datasheet. Pin A is the anode and pin K the cathode.

## Accuracy label

`generic-model`

## Sources

- Vishay 1N4001 to 1N4007 datasheet, https://www.vishay.com/docs/88503/1n4001.pdf (listed in `docs/ledgers/sources.json`). The text of the ratings and electrical characteristics tables was read; the figures were not read.
- 1N4007 column values read: VRRM 1000 V, IF(AV) 1.0 A, IFSM 30 A (8.3 ms sine), VF 1.1 V max at 1.0 A, IR 5.0 uA max at 25 C and 50 uA at 125 C, CJ 15 pF typ (4 V, 1 MHz).

## Model

A Shockley junction (`junctionList` in `src/simulation/spiceSolver.ts`) with ideality factor 1.8, pinned through the catalog point `forwardVoltage` 0.75 V at 5 mA. At 1 A this gives about 1.0 V, under the datasheet 1.1 V maximum. The 0.75 V at 5 mA point is a generic value, not a datasheet number. No reverse breakdown at 1000 V, no reverse recovery, no capacitance, no temperature dependence. The catalog spec text shows the datasheet figures (Vf 1.1 V max at 1 A, Vrrm 1000 V, If 1 A).

## Test cases

- `src/__tests__/diodeCards.test.ts` - "forward voltage at about 1 A is below the datasheet maximum of 1.1 V".
- `src/__tests__/diodeCards.test.ts` - "reverse leakage at 5 V is far below the 5 uA datasheet maximum at rated voltage".
- `src/__tests__/diodeCards.test.ts` - "catalog spec shows the datasheet 1.1 V maximum at 1 A, 1000 V and 1 A".
- `src/__tests__/flyback.test.ts` - "a 1N4007 across the motor, cathode to the supply, silences it".
- `src/__tests__/diodeCards.test.ts` - "1N4007 at about 1 mA is 0.675 V and at about 100 mA is 0.889 V" (pins the n = 1.8 fit at a second current).

## Known limits

- The forward curve is a fit through one generic point, not the datasheet curve.
- Surge current (30 A), average current (1 A), reverse voltage (1000 V) and reverse recovery are not modelled and raise no fault.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
