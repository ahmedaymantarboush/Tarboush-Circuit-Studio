# Validation card: 1N4148 Signal Diode

## Part

- Catalog kind: `diode-1n4148`
- Manufacturer and part number: Vishay Semiconductors 1N4148 (doc 81857 Rev 1.6, 07-Nov-2024), DO-35 axial.
- Package / dimensions source: same datasheet, page 3. The cathode band is at one end of the body. Pin A is the anode and pin K the cathode.

## Accuracy label

`generic-model`

## Sources

- Vishay 1N4148 datasheet, https://www.vishay.com/docs/81857/1n4148.pdf (listed in `docs/ledgers/sources.json`). Pages 1 to 3 were opened: absolute maximum ratings, electrical characteristics and Fig. 1 to 3.
- Values read: VRRM 100 V, VR 75 V, IF 300 mA continuous, IF(AV) 150 mA, IFSM 2 A (1 us), Ptot 440 mW; VF 1 V max at IF = 10 mA; IR 25 nA max at VR = 20 V and 5 uA max at VR = 75 V; breakdown 100 V typ; CD 4 pF max; trr 8 ns max.

## Model

A Shockley junction (`junctionList` in `src/simulation/spiceSolver.ts`) with ideality factor 1.8, pinned through the catalog point `forwardVoltage` 0.7 V at 5 mA, then solved exactly. At 10 mA this gives about 0.73 V, under the datasheet 1 V maximum. The 0.7 V at 5 mA point is a generic silicon value; it is not a number printed in the datasheet. No reverse breakdown, no reverse recovery, no junction capacitance, no temperature dependence. The catalog spec text now shows the datasheet figures (Vf 1 V max at 10 mA, If 300 mA, Vrrm 100 V).

## Test cases

- `src/__tests__/diodeCards.test.ts` - "forward voltage at 10 mA is below the datasheet maximum of 1 V".
- `src/__tests__/diodeCards.test.ts` - "reverse leakage at 5 V is far below the 5 uA datasheet maximum at 75 V".
- `src/__tests__/diodeCards.test.ts` - "catalog spec shows the datasheet forward-voltage maximum and continuous current, not the old 0.72 V / 200 mA".
- `src/__tests__/diodeCards.test.ts` - "1N4148 at about 1 mA is 0.625 V and at about 100 mA is 0.839 V" (pins the n = 1.8 fit at a second current).

## Known limits

- The forward curve is a fit through one generic point. Fig. 2 of the datasheet (25 C) was read by eye only, so no typical-curve number is claimed.
- Reverse voltage above 100 V, reverse recovery (8 ns max) and power limits (Ptot 440 mW, IF 300 mA) are not modelled and raise no fault.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
