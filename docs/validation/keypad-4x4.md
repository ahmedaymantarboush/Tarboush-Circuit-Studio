# Validation card: 4x4 Membrane Matrix Keypad

## Part

- Catalog kind: `keypad-4x4`
- Catalog name and part number: 4x4 Membrane Matrix Keypad, KEYPAD-4X4.
- Pins in the catalog: R1, R2, R3, R4, C1, C2, C3, C4. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- None. The catalog link for this part is a product page or an article, not a datasheet, so no datasheet is cited and no figure is taken from any source.

## Model

Symbol and pins only. Nothing in the simulator reads this part's pins, so a sketch or circuit gets no behaviour from it and the part draws no modelled current. No protocol, register, display or electrical model exists.

## Test cases

- `src/__tests__/labelCards.test.ts` - "keypad-4x4 card: visual-only, pins match the catalog, classifier level is visual"; it records the pin ids and the classification only.

## Known limits

- No electrical, protocol or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.

## Status

draft, reviewer: pending QA, date: 2026-11-26
