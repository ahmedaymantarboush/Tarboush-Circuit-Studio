# Validation card: P-MOSFET (IRF9540N)

## Part

- Catalog kind: `mosfet-irf9540`
- Manufacturer and part number: International Rectifier (now Infineon) IRF9540NPbF, HEXFET P-channel power MOSFET, TO-220AB, sheet PD-94790A (01/23/04).
- Package / dimensions source: same sheet. Leads: 1 gate, 2 drain, 3 source, 4 drain (tab). The catalog pins are named G, D and S, so the lead order is not drawn.

## Accuracy label

`generic-model`

## Sources

- IRF9540NPbF datasheet, https://www.infineon.com/dgdl/irf9540npbf.pdf (listed in `docs/ledgers/sources.json`). Pages 1 and 2 were opened and read as images: absolute maximum ratings, electrical characteristics, source-drain characteristics.
- Values read: VDSS -100 V; ID -23 A (TC 25 C) and -16 A (TC 100 C); PD 140 W; VGS +/-20 V; RDS(on) 0.117 ohm max at VGS -10 V, ID -11 A; VGS(th) -2.0 V min and -4.0 V max at ID -250 uA; IS (body diode) -23 A; VSD -1.6 V max at IS -11 A; Ciss 1300 pF typ.

## Model

A square-law channel (`mosfetList` in `src/simulation/spiceSolver.ts`) with threshold `vth` 3 V (inside the datasheet band 2 to 4 V, a mid value, not a typical from the sheet) and transconductance set so RDS(on) is 0.117 ohm at VGS -10 V (`rdsOn`, `rdsOnVgs`). 0.117 ohm is the datasheet MAXIMUM, so the model is on the slow side of a typical part. The body diode is the generic silicon junction (0.7 V at 5 mA, not a datasheet value); at about 1 A it drops 0.95 V, under the 1.6 V maximum. No capacitances or switching times, no avalanche, no temperature dependence, no VGS limit fault, no current or power-limit fault.

## Test cases

- `src/__tests__/pmosfet.test.ts` - "gate at ground, source at 12 V (VSG 12 V): fully on, the 1k load sees 12 * 1000 / (1000 + 0.117) = 11.9986 V".
- `src/__tests__/pmosfet.test.ts` - "RDS(on) is the datasheet 0.117 ohm at VSG = 10 V: 10 V into a 1 ohm load leaves 10 / 1.117 = 8.953 V on the drain (1 percent)".
- `src/__tests__/pmosfet.test.ts` - "gate tied to the source (VSG 0 V): off, the load sees about 0 V".
- `src/__tests__/irf9540Card.test.ts` - "catalog threshold sits inside the datasheet band 2.0 to 4.0 V".
- `src/__tests__/irf9540Card.test.ts` - "below the datasheet minimum threshold (VSG 1.9 V) the part is off; above the maximum (4.1 V) it conducts".
- `src/__tests__/irf9540Card.test.ts` - "the body diode at about 1 A drops under the datasheet VSD maximum of 1.6 V".
- `src/__tests__/irf9540Card.test.ts` - "catalog spec shows RDS(on) as the datasheet maximum at its test condition".

## Known limits

- VGS(th) is a single value. The real part varies from -2 to -4 V, so a gate drive between those voltages can switch on in the simulation and not on a real part, or the reverse.
- Drain current (-23 A), power (140 W), VDS (-100 V) and VGS (+/-20 V) are not checked and raise no fault.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
