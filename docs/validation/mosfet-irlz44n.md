# Validation card: N-MOSFET Logic Level (IRLZ44N)

## Part

- Catalog kind: `mosfet-irlz44n`
- Manufacturer and part number: International Rectifier (now Infineon) IRLZ44NPbF, HEXFET power MOSFET, TO-220AB.
- Package / dimensions source: Infineon datasheet "IRLZ44NPbF" (PD-94831, 11/11/03), page 1 symbol and package outline lead assignments: 1 gate, 2 drain, 3 source, 4 drain tab.

## Accuracy label

`generic-model`

## Sources

- IRLZ44NPbF HEXFET power MOSFET datasheet (PD-94831), International Rectifier / Infineon, https://www.infineon.com/assets/row/public/documents/24/49/infineon-irlz44n-datasheet-en.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json. Read as page images: page 1 (VDSS 55 V, RDS(on) 0.022 ohm, ID 47 A, absolute maximum ratings) and page 2 (electrical characteristics and source-drain ratings).

## Model

Level-1 (Shichman-Hodges) channel in `src/simulation/spiceSolver.ts`, symmetric for a negative VDS, with kp = 1 / (rdsOn x (VGS_ref - Vth)). The catalog props are Vth = 1.5 V and rdsOn = 0.022 ohm, applied at VGS_ref = 5 V (the solver default). Plus a generic silicon body diode (anode on the source, 0.7 V at 5 mA), not a datasheet fit.

| Quantity | Datasheet (page 2, TJ = 25 C) | Model |
|---|---|---|
| VGS(th) | 1.0 V min, 2.0 V max (VDS = VGS, ID = 250 uA) | 1.5 V, inside the range |
| RDS(on) at VGS 10 V, ID 25 A | 0.022 ohm max | not what the model uses at 5 V (about 9 mOhm at 10 V in the model, below the maximum) |
| RDS(on) at VGS 5 V, ID 25 A | 0.025 ohm max | about 24 mOhm, under the maximum |
| RDS(on) at VGS 4 V, ID 21 A | 0.035 ohm max | about 36.7 mOhm, 5 percent above the maximum |
| VSD (body diode) | 1.3 V max at IS 25 A, VGS 0 V | about 1.1 V, under the maximum |

The datasheet lists maximum values for RDS(on) and VSD, with no typical value, so the model is compared against maxima only.

## Test cases

- `src/__tests__/irlz44nDatasheet.test.ts` - "catalog: VDSS 55 V, ID 47 A, RDS(on) 22 mOhm (the 10 V maximum), VGS(th) 1.0 to 2.0 V with the model threshold inside it".
- `src/__tests__/irlz44nDatasheet.test.ts` - "VGS 5 V, ID about 25 A: the model RDS(on) is at or under the datasheet maximum 25 mOhm".
- `src/__tests__/irlz44nDatasheet.test.ts` - "VGS 4 V, ID about 21 A: the model RDS(on) is about 36.7 mOhm, 5 percent above the datasheet maximum 35 mOhm (known limit)".
- `src/__tests__/irlz44nDatasheet.test.ts` - "body diode at IS about 25 A (drain and source swapped, gate off): generic junction, VSD under the datasheet 1.3 V maximum".
- `src/__tests__/mosfetBodyDiode.test.ts` - "N channel with drain and source swapped, gate off: the body diode conducts, load node about one diode drop (0.6 to 1.0 V), not 5 V".
- `src/__tests__/pinouts.test.ts` - "mosfet-irlz44n (Infineon IRLZ44N, TO-220AB): leads 1 gate, 2 drain, 3 source (tab is drain); drain drawn above source".

## Known limits

- The catalog RDS(on) of 22 mOhm is the datasheet maximum at VGS 10 V, but the solver applies it at VGS 5 V. The result happens to sit under the 5 V maximum, yet it is 5 percent above the 4 V maximum.
- No gate charge, capacitances (Ciss 1700 pF typ) or switching times, no avalanche rating, no temperature dependence of RDS(on) or Vth, no reverse recovery of the body diode (trr 80 ns typ).
- The body diode forward drop is a generic junction, not a fit to the datasheet VSD.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
