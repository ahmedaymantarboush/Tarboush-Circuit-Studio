# Validation card: Half Breadboard (400 Tie-Points)

## Part

- Catalog kind: `breadboard-half`
- Catalog name and part number: Half Breadboard (400 Tie-Points), BB-400.
- Pins in the catalog: 64. The four rails TOP_PLUS, TOP_MINUS, BOT_PLUS, BOT_MINUS, and the 60 strips C01_AE to C30_AE (rows a to e of position 1 to 30) and C01_FJ to C30_FJ (rows f to j). Ids and geometry are in `src/parts/breadboardStrips.ts`.
- Old pin ids ROW_1, ROW_5, ROW_10, ROW_15, ROW_20, ROW_25 are kept as aliases of C01_AE, C05_AE, C10_AE, C15_AE, C20_AE, C25_AE (the upper strip of the same position). The solver, the net builder, the exports, the canvas and the project loader all read the one resolver; a saved file is rewritten to the new ids when it is opened, with a notice listing each wire. The autosaved draft, a project file, a folder and the demos go through the loader and show the notice. A project saved to browser storage (My projects) and loaded back, and a project object already in memory with old ids (an AI edit, a script), skip the loader and show no notice; the solver, nets, exports and canvas still resolve the old ids to the same strips.

## Accuracy label

`ideal`

## Sources

- BPS BB300/BB400/BB400T sheet (Jameco copy), https://www.jameco.com/Jameco/Products/ProdDS/2123830.pdf, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: circuit area 60 vertical columns of 5 connected holes, plus 4 rails (distribution strips) running horizontally; 0.1 in (2.54 mm) pitch; rating 36 V, 2 A; stray capacitance 2 to 25 pF per contact, relatively high contact resistance. The catalog link was the Wikipedia article; it is now this sheet and the spec has the rating.

## Model

Each of the 64 pins is one strip or rail, a perfect conductor: a wire to a pin joins it to every other wire on that pin. The four rails (TOP_PLUS, TOP_MINUS, BOT_PLUS, BOT_MINUS) are four separate nets, as the sheet's four rails are. An older solver step joined TOP_PLUS to BOT_PLUS and TOP_MINUS to BOT_MINUS, which a real board does not do; it is removed, and a wire between them (a jumper) joins them as on the bench. Nothing is joined inside the part. `ideal`.

## Test cases

- `src/__tests__/breadboardStrips.test.ts` - all 64 pins isolated (one solve per source pin, 64 x 64 results), all six rail pairs, jumpers, the alias table, load/save/reload, wire position, pin geometry.
- `src/__tests__/breadboardCards.test.ts` - "pins, specs and classification" (4 tests), "breadboard-half strips" (a strip is one net; top and bottom rails are NOT joined; + and - rails and columns separate; a jumper joins rails).
- `src/__tests__/electricalProbes.test.ts` - "breadboard-half power rails" (changed: it asserted the top and bottom rails were joined).

## Known limits

- Pin hit boxes are 12 px (one hole pitch) so neighbouring strips do not overlap; at 50% canvas zoom that is 6 screen px. This is below the 24 px target size of WCAG 2.5.8 and is a stated limit, not a conformance claim.
- No contact resistance, no stray capacitance (2 to 25 pF per contact), no 36 V or 2 A rating check.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
