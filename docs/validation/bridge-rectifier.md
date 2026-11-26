# Validation card: Bridge Rectifier (MB10S)

## Part

- Catalog kind: `bridge-rectifier`
- Manufacturer and part number: Diodes Incorporated MB10S, 0.8 A surface mount glass passivated bridge rectifier, case MBS, DS39045 Rev 3-2 (March 2017).
- Package / dimensions source: same datasheet, page 1. Pin 1 is +, pin 2 and pin 4 are the two AC (~) pins, pin 3 is -. The catalog pins are AC1, AC2, PLUS and MINUS.

## Accuracy label

`generic-model`

## Sources

- Diodes Inc MB10S datasheet, https://www.diodes.com/assets/Datasheets/MB10S.pdf (listed in `docs/ledgers/sources.json`). Pages 1 and 2 were opened; the internal schematic on page 1 was read as an image.
- Values read: VRRM 1000 V; IO 0.8 A on the larger pad and 0.5 A on the smaller pad; IFSM 30 A (8.3 ms); VF 0.93 V typ and 1.1 V max per element at IF = 0.8 A; IR 0.2 uA typ and 5 uA max at VR = 1000 V (25 C); CT 8 pF typ.
- The catalog used to link the Vishay MB2S/MB4S/MB6S sheet (doc 88661). That sheet covers 200 V to 600 V parts and not the MB10S, so the link now points to the Diodes Inc sheet.

## Model

Four Shockley junctions (`junctionList` in `src/simulation/spiceSolver.ts`, `bridge-rectifier` branch) with ideality factor 1.8, pinned through the catalog point `forwardVoltage` 1.0 V at 0.4 A. The solver gives about 1.05 V per conducting element at 0.8 A, between the datasheet typical (0.93 V) and maximum (1.1 V). The 1.0 V at 0.4 A point is a generic value, not a number from this sheet. Each AC pin conducts to + and - conducts to each AC pin, matching the internal schematic. No reverse breakdown, no capacitance, no temperature dependence.

## Test cases

- `src/__tests__/bridgeCard.test.ts` - "per-element forward voltage at about 0.8 A is under the 1.1 V maximum (and not under the 0.93 V typical: the model is the conservative side)".
- `src/__tests__/bridgeCard.test.ts` - "full wave: the + pin is positive whichever AC pin carries the 5 V".
- `src/__tests__/bridgeCard.test.ts` - "reverse blocking: 5 V on + leaks far less than the 5 uA maximum into a 1 kohm load on each AC pin".
- `src/__tests__/bridgeCard.test.ts` - "catalog spec and datasheet link are the MB10S ones (1000 V, 0.8 A, VF 1.1 V max at 0.8 A), not the MB2S/4S/6S sheet".
- `src/__tests__/golden/circuits.test.ts` - "bridge rectifier MB10S with 5 V on AC1 does not crash the solver and powers a 1k load".

## Known limits

- The forward curve is a fit through one generic point; the sheet's typical curve was not read.
- Surge current (30 A), average current (0.8 A or 0.5 A by pad), reverse voltage (1000 V) and thermal limits are not modelled and raise no fault.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
