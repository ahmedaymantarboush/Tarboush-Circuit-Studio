# Validation card: Mini Breadboard (170 Tie-Points)

## Part

- Catalog kind: `breadboard-mini`
- Catalog name and part number: Mini Breadboard (170 Tie-Points), BB-170.
- Pins in the catalog: 34 strip pins, C01_AE to C17_AE (rows a to e) and C01_FJ to C17_FJ (rows f to j), one per 5-hole strip. The old COL_1, COL_5, COL_10 and COL_15 ids stay as aliases of the upper strip of their column, so every saved wire keeps its net.

## Accuracy label

`ideal`

## Sources

- BPS BB170 sheet (Jameco copy), https://www.jameco.com/Jameco/Products/ProdDS/2890287.pdf, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: 170 tie points, 0.1 in pitch, rating 36 V, 2 A max. The sheet does not describe the strip layout.
- Pimoroni, Anatomy of a Mini Breadboard, https://learn.pimoroni.com/article/anatomy-of-a-mini-breadboard, opened 2026-11-26 (tutorial, not a manufacturer sheet). Read: 17 columns of 10 holes, each split by the centre notch into two isolated 5-hole strips; no power or ground busses. The catalog link was the Wikipedia article; it is now the BB170 sheet.

## Model

Each pin is one 5-hole strip, a perfect conductor, and the 34 strips are 34 separate nets: the centre notch isolates the two strips of a column from each other. There are no rails. Nothing is joined inside the part. `ideal`.

## Test cases

- `src/__tests__/breadboardCards.test.ts` - "pins, specs and classification" and "breadboard-mini strips" (every strip is one net, the two strips of a column are separate, and a saved COL_n alias lands on the upper strip).

## Known limits

- Sample pins only: 4 of the 17 columns are pins and a pin is a whole column (ledger: breadboard-sample-pins).
- The strip layout comes from a tutorial page, not from the sheet.
- No contact resistance, no stray capacitance, no 36 V or 2 A rating check.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
