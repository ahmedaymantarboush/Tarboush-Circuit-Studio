# Validation card: Dotted PCB Board (12 × 7)

## Part

- Catalog kind: `perfboard-12x7`
- Catalog name and part number: Dotted PCB Board (12 × 7), PERFBOARD-2.54.
- Pins in the catalog: 84 pins, R1C1 to R7C12. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- None. The catalog link for this part is a product page or an article, not a datasheet, so no datasheet is cited and no figure is taken from any source.

## Model

Symbol and pins only. Nothing in the simulator reads this part's pins, so a sketch or circuit gets no behaviour from it and the part draws no modelled current. No protocol, register, display or electrical model exists.

## Test cases

- `src/__tests__/labelCards.test.ts` - "perfboard-12x7 card: visual-only, pins match the catalog, classifier level is visual"; it records the pin ids and the classification only.

## Known limits

- No electrical, protocol or display behaviour of any kind. Nothing may be claimed beyond pin names and the symbol.

## Status

draft, reviewer: pending QA, date: 2026-11-26
