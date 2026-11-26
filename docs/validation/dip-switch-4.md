# Validation card: 4-Way DIP Switch

## Part

- Catalog kind: `dip-switch-4`
- Catalog name and part number: 4-Way DIP Switch, DIP-SW-4.
- Pins in the catalog: A1, A2, A3, A4, B1, B2, B3, B4.

## Accuracy label

`ideal`

## Sources

- CTS Series 206 DIP switch datasheet, https://www.ctscorp.com/Files/DataSheets/Switches/DIP-Switches/CTS-Switches-DIP-206-Series-Datasheet.pdf, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: SPST circuit choice, contact resistance 50 mohm max initial, 100 mohm at end of life, nonswitching rating 100 mA or 50 VDC, life test 10,000 cycles at 50 mA 24 VDC. The sheet's pin numbering is in figures that were not read.
- The old catalog link (ctscorp.com/wp-content/uploads/206.pdf) returned HTTP 403; it now points at the sheet above. Which CTS part and position count (4) this symbol stands for is not established.

## Model

Each of `sw1` to `sw4` joins its own pair Ai to Bi into one net; the four positions are independent and no pair connects to another. Perfect short or open circuit. `ideal`.

## Test cases

- `src/__tests__/switchCards.test.ts` - "4-way DIP switch: four independent SPST contacts" (each position closes only its own pair) and "a closed position does not connect to another pair".

## Known limits

- No contact resistance (50 mohm max initial), no current or voltage rating check (nonswitching 100 mA or 50 VDC), no switch capacitance (5 pF).
- Pin numbering vs the sheet is UNVERIFIED (A and B labels are the catalog's).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
