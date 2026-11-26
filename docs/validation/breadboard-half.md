# Validation card: Half Breadboard (400 Tie-Points)

## Part

- Catalog kind: `breadboard-half`
- Catalog name and part number: Half Breadboard (400 Tie-Points), BB-400.
- Pins in the catalog: TOP_PLUS, TOP_MINUS, ROW_1, ROW_5, ROW_10, ROW_15, ROW_20, ROW_25, BOT_PLUS, BOT_MINUS.

## Accuracy label

`ideal`

## Sources

- BPS BB300/BB400/BB400T sheet (Jameco copy), https://www.jameco.com/Jameco/Products/ProdDS/2123830.pdf, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: circuit area 60 vertical columns of 5 connected holes, plus 4 rails (distribution strips) running horizontally; 0.1 in (2.54 mm) pitch; rating 36 V, 2 A; stray capacitance 2 to 25 pF per contact, relatively high contact resistance. The catalog link was the Wikipedia article; it is now this sheet and the spec has the rating.

## Model

Each pin is one strip, a perfect conductor: a wire to a pin joins it to every other wire on that pin. The four rails (TOP_PLUS, TOP_MINUS, BOT_PLUS, BOT_MINUS) are four separate nets, as the sheet's four rails are. An older solver step joined TOP_PLUS to BOT_PLUS and TOP_MINUS to BOT_MINUS, which a real board does not do; it is removed, and a wire between them (a jumper) joins them as on the bench. Nothing is joined inside the part. `ideal`.

## Test cases

- `src/__tests__/breadboardCards.test.ts` - "pins, specs and classification" (4 tests), "breadboard-half strips" (a strip is one net; top and bottom rails are NOT joined; + and - rails and columns separate; a jumper joins rails).
- `src/__tests__/electricalProbes.test.ts` - "breadboard-half power rails" (changed: it asserted the top and bottom rails were joined).

## Known limits

- Sample pins only: 6 of the 60 columns are pins and a pin is a whole column, so the two 5-hole strips of a column are not separate (ledger: breadboard-sample-pins).
- No contact resistance, no stray capacitance (2 to 25 pF per contact), no 36 V or 2 A rating check.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
