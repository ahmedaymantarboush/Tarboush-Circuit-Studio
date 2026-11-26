# Validation card: 7-Segment 1-Digit Display

## Part

- Catalog kind: `seven-seg-1digit`
- Catalog name and part number: 7-Segment 1-Digit Display, 7SEG-5161AS.
- Pins in the catalog: A, B, C, D, E, F, G, DP, GND. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- Datasheet link recorded in the catalog: https://www.kingbrightusa.com/images/catalog/SPEC/SA56-11SRWA.pdf (proprietary-own, listed in docs/ledgers/sources.json). It was not opened for this card and no figure from it is used.

## Model

Symbol and pins only. Nothing in the simulator reads this part's pins, so a sketch or circuit gets no behaviour from it and the part draws no modelled current. No protocol, register, display or electrical model exists.

## Test cases

- `src/__tests__/labelCards.test.ts` - "seven-seg-1digit card: visual-only, pins match the catalog, classifier level is visual"; it records the pin ids and the classification only.

## Known limits

- No electrical, protocol or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.

## Status

draft, reviewer: pending QA, date: 2026-11-26
