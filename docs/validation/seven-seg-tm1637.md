# Validation card: 4-Digit 7-Segment (TM1637)

## Part

- Catalog kind: `seven-seg-tm1637`
- Catalog name and part number: 4-Digit 7-Segment (TM1637), TM1637-4DIG.
- Pins in the catalog: CLK, DIO, VCC, GND. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- Datasheet link recorded in the catalog: https://www.mcielectronics.cl/website_MCI/static/documents/Datasheet_TM1637.pdf (proprietary-own, listed in docs/ledgers/sources.json). It was not opened for this card and no figure from it is used.

## Model

Symbol and pins only. Nothing in the simulator reads this part's pins, so a sketch or circuit gets no behaviour from it and the part draws no modelled current. No protocol, register, display or electrical model exists.

## Test cases

- `src/__tests__/labelCards.test.ts` - "seven-seg-tm1637 card: visual-only, pins match the catalog, classifier level is visual"; it records the pin ids and the classification only.

## Known limits

- No electrical, protocol or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.

## Status

draft, reviewer: pending QA, date: 2026-11-26
