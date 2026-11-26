# Validation card: A4988 Stepper Motor Driver

## Part

- Catalog kind: `a4988-driver`
- Catalog name and part number: A4988 Stepper Motor Driver, A4988.
- Pins in the catalog: EN, STEP, DIR, VDD, GND, VMOT, 1A, 1B, 2A, 2B. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- Datasheet link recorded in the catalog: https://www.pololu.com/file/0J450/a4988_DMOS_microstepping_driver_with_translator.pdf (proprietary-own, listed in docs/ledgers/sources.json). It was not opened for this card and no figure from it is used.

## Model

Symbol and pins only. Nothing in the simulator reads this part's pins, so a sketch or circuit gets no behaviour from it and the part draws no modelled current. No protocol, register, display or electrical model exists.

## Test cases

- `src/__tests__/labelCards.test.ts` - "a4988-driver card: visual-only, pins match the catalog, classifier level is visual"; it records the pin ids and the classification only.

## Known limits

- No electrical, protocol or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.

## Status

draft, reviewer: pending QA, date: 2026-11-26
