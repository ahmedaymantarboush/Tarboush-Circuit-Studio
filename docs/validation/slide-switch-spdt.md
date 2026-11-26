# Validation card: SPDT Slide Switch

## Part

- Catalog kind: `slide-switch-spdt`
- Catalog name and part number: SPDT Slide Switch, SS12D00.
- Pins in the catalog: L, COM, R.

## Accuracy label

`ideal`

## Sources

- C&K SS series miniature slide switches (Mouser copy), https://www.mouser.com/datasheet/2/60/ss-1280350.pdf, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: SS-12D1305/1505 variants, 1P2T non-shorting, contact rating 0.3 A at 6 VDC, initial contact resistance 70 mohm max, insulation resistance 100 Mohm min. SS-12D00 itself is not named in the text read, so these are the series figures. The catalog link was https://www.ckswitches.com/media/1428/ss.pdf, which returns the C&K home page, not a sheet; it now points here and the spec has the rating `0.3 A @ 6 VDC`.
- SS-12D00 product page, https://www.liukg.com/en/products/ss-12d00, proprietary-own, opened 2026-11-26 (vendor page, not a drawing). Read: SPDT, 0.3 A, 50 VDC, contact resistance 30 mohm max. It differs from the C&K series figures (6 VDC, 70 mohm), which fits a generic part made by several vendors; the catalog uses the C&K 6 VDC figure and does not check it.
- No pin drawing was read, so the pin order (COM in the middle) and which slider position joins COM to L are UNVERIFIED.

## Model

COM is joined to L when `closed` is false and to R when it is true (net union in the solver). Never both, never neither: the part is treated as non-shorting with no open position. A closed contact is a perfect short. The labels were `L (NC)` and `R (NO)`; a slide switch has no normally closed contact, so they are now `L` and `R` (pin ids unchanged, saved projects unaffected). `ideal`.

## Test cases

- `src/__tests__/slideSwitchCard.test.ts` - "pins, specs and classification" (pins L, COM, R; no NC/NO labels; sheet link and rating; electrical).
- `src/__tests__/slideSwitchCard.test.ts` - "contact" (closed false: 5 V to the L load and 0 V to the R load; closed true: the reverse; never both at 5 V).

## Known limits

- Pin order and the slider-position to L/R mapping are unverified (no drawing read).
- No contact resistance (30 to 70 mohm max), no break-before-make or bounce, no rating check (0.3 A, 6 to 50 VDC depending on the sheet), no insulation resistance.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
