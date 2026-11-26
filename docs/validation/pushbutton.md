# Validation card: Tactile Pushbutton (NO)

## Part

- Catalog kind: `pushbutton`
- Catalog name and part number: Tactile Pushbutton (NO), SW-TACT-6X6.
- Pins in the catalog: A (label 1), B (label 2).

## Accuracy label

`ideal`

## Sources

- Omron B3F datasheet, https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: contact form SPST-NO, rating 1 to 50 mA at 3 to 24 VDC, contact resistance 100 mohm max, bounce 5 ms max. The catalog spec said bounce `< 5 ms`; it now says `5 ms max` as the sheet does.

## Model

`pressed` or `latched` joins pins A and B into one net in the solver (`pushbutton` behavior, net union); otherwise they are unconnected. A closed contact is a perfect short and an open contact is an open circuit. `ideal`.

## Test cases

- `src/__tests__/switchCards.test.ts` - "pushbutton: pins A and B (labels 1 and 2) ..." and "pushbutton contact" (open 0 V, pressed 5 V, latched 5 V through a 1 k load).

## Known limits

- No contact resistance (sheet 100 mohm max), no bounce (5 ms max), no insulation resistance, no minimum or maximum load rating check (1 to 50 mA, 3 to 24 VDC); a closed contact carries any current and voltage.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
