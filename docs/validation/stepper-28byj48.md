# Validation card: 28BYJ-48 Unipolar Stepper + ULN2003

## Part

- Catalog kind: `stepper-28byj48`
- Catalog name and part number: 28BYJ-48 Unipolar Stepper + ULN2003, 28BYJ-48.
- Pins in the catalog: IN1, IN2, IN3, IN4, VCC, GND. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- Datasheet link recorded in the catalog: https://www.mouser.com/datasheet/2/758/stepd-01-data-sheet-1143075.pdf (proprietary-own, listed in docs/ledgers/sources.json). It was not opened for this card and no figure from it is used.

## Model

Symbol and pins only. Nothing in the simulator reads this part's pins, so a sketch or circuit gets no behaviour from it and the part draws no modelled current. No protocol, register, display or electrical model exists.

## Test cases

- `src/__tests__/labelCards.test.ts` - "stepper-28byj48 card: visual-only, pins match the catalog, classifier level is visual"; it records the pin ids and the classification only.

## Known limits

- No electrical, protocol or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.

## Status

draft, reviewer: pending QA, date: 2026-11-26
