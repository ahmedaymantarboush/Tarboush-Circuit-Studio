# Validation card: Toggle Switch (SPST)

## Part

- Catalog kind: `toggle-switch`
- Catalog name and part number: Toggle Switch (SPST), SW-TOGGLE.
- Pins in the catalog: A, B.

## Accuracy label

`ideal`

## Sources

- C&K 7000 series miniature toggle switches datasheet (Littelfuse copy), https://www.littelfuse.com/assetdocs/littelfuse-ck-toggle-7000-series-datasheet?assetguid=fed01bc6-88d0-4bda-b896-13c98cf9e90e, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: Q contacts 5 A at 120 V AC or 28 V DC, B contacts 0.4 VA max at 20 V, contact resistance below 10 mohm typ, 7101 is a single-pole on-none-on model.
- The previous catalog link (ckswitches.com/media/1422/7000.pdf) opened a homepage with no figures, and its spec `5A @ 125V` is not on the sheet; the spec now reads `5 A @ 120 V AC / 28 V DC (Q contacts)`. The part number SW-TOGGLE is generic: which 7000-series model this symbol stands for is not established.

## Model

`closed` joins pins A and B into one net; open leaves them unconnected. Perfect short or open circuit. `ideal`.

## Test cases

- `src/__tests__/switchCards.test.ts` - "toggle-switch: SPST pins A and B ..." and "SPST toggle contact" (open 0 V, closed 5 V).

## Known limits

- No contact resistance (below 10 mohm typ), no current or voltage rating check (Q contacts 5 A at 28 V DC; B contacts 0.4 VA max), no bounce.
- The catalog symbol is a plain SPST; the 7000 series is multi-pole and multi-position, and the exact model is not stated.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
