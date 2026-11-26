# Validation card: NTC Thermistor (10k, NTCLE100E3103)

## Part

- Catalog kind: `thermistor-ntc` (a different kind from `ntc-3950`, the Cantherm MF52 B3950 part with its own card)
- Manufacturer and part number: Vishay NTCLE100E3103*B0 (catalog part number was NTC-MF52-10K)
- Package / dimensions source: none. A two-pin symbol (1, 2); the sheet's radial drawing is not drawn.

## Accuracy label

`generic-model`

## Sources

- Vishay NTCLE100E3 datasheet (document 29049, revision 07-May-2025), https://www.vishay.com/docs/29049/ntcle100.pdf (text extracted from the opened PDF, pages 1, 2 and the R/T table on page 10): NTCLE100E3103 R25 10 kohm, B25/85 3977 K +-0.75 percent, -40 to +125 C, tau 15 s, 500 mW at 55 C. Listed in `docs/ledgers/sources.json`.

## Model

R(T) = R25 x exp(B x (1/T - 1/298.15)) with R25 10 kohm and B 3977 K (props `r25`, `beta`), T from the `temperatureC` prop. The old catalog said MF52 with B 3950 K and linked this Vishay sheet, which lists 3977 K for the 10 kohm part, so the part number, B and spec text now follow the Vishay sheet. The catalog text said "Steinhart-Hart"; the code was always the beta equation. Solver and model kernel now call one function `ntcBetaResistance`. The slider now spans the sheet range, -40 to +125 C (was -20 to 100).

## Test cases

- `src/__tests__/ntcCard.test.ts` - "25 C is R25 10000 ohm".
- `src/__tests__/ntcCard.test.ts` - "85 C reads 1070 ohm within 1 percent (table 1070)".
- `src/__tests__/ntcCard.test.ts` - "100 C reads 677.3 ohm within 2 percent (table 677.3)".
- `src/__tests__/ntcCard.test.ts` - "0 C reads 32554 ohm within 5 percent (table 32 554)".
- `src/__tests__/ntcCard.test.ts` - "125 C, the top of the slider, reads 338.7 ohm within 5 percent (table 338.7; the model is 3.6 percent high)".
- `src/__tests__/ntcCard.test.ts` - "50 C reads 3605 ohm within 2 percent (table 3605)".
- `src/__tests__/ntcCard.test.ts` - "the ntc-beta kernel source and the solver share one formula; the default beta is 3950 only for the ntc-3950 part".
- `src/__tests__/ntcCard.test.ts` - "catalog: NTCLE100E3103 with B 3977 K (not the MF52 3950), range -40 to 125 C, link is the Vishay 29049 sheet, slider spans the sheet range".

## Known limits

- A single B value fits the table only in the middle of the range. Model against the sheet table (10k column): +0.03 percent at 85 C (1070.3 vs 1070), -1.16 percent at 50 C, +1.13 percent at 100 C, +3.56 percent at 125 C (350.8 vs 338.7, the top of the slider), +4.14 percent at 0 C, and +24.1 percent at -40 C (412 kohm vs 332 kohm, the bottom of the slider). The sheet table is not embedded.
- No self-heating (dissipation factor 7 mW/K per the sheet), no 15 s thermal response, no tolerance (R25 2 to 5 percent, B 0.75 percent) and no 500 mW check.
- The `r25` and `beta` fallbacks inside the solver are never reached for a catalog part because the catalog default props always supply them.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
