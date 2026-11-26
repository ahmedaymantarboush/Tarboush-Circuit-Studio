# Validation card: 18650 Li-Ion Cell (3.6 V)

## Part

- Catalog kind: `battery-18650`
- Manufacturer and part number: Panasonic (SANYO) NCR18650B, the cell the catalog link points to. The catalog said BAT-18650-2600, 3.7 V and 2600 mAh; none of that is on the linked sheet.
- Package / dimensions source: The simulator draws a two-pin symbol (+, -) only; no package drawing is used.

## Accuracy label

`ideal`

## Sources

Panasonic NCR18650B datasheet (version 13.11 R1), https://www.batteryspace.com/prod-specs/NCR18650B.pdf (opened, 2026-11-26; in `docs/ledgers/sources.json`). Read, page 1: nominal voltage 3.6 V, rated capacity min 3200 mAh (20 C), capacity min 3250 mAh and typ 3350 mAh (25 C), charge CC-CV to 4.20 V, discharge cut-off 2.50 V.

## Model

An ideal voltage source of the `voltage` prop between pin A (+) and pin B (-): a source row in the MNA matrix (`power-vcc` in `src/simulation/spiceSolver.ts`), with pin B as the reference. By default no internal resistance, so no voltage sag under load; the optional `internalResistanceOhm` property (user-supplied, default 0, in ohms, no sheet value is built in) puts that resistance in series with the source, no temperature effect, no discharge curve and no depletion. `capacityMah` is a catalog number used only for the battery life estimate text in the bottom dock; it does not change any solved value. Catalog values changed to the linked sheet: `voltage` 3.6 (was 3.7), `capacityMah` 3350 typical (was 2600), part number NCR18650B. A real cell runs from 4.2 V full to 2.5 V cut-off; the model holds one value.

## Test cases

- `src/__tests__/batteryInternalResistance.test.ts` - "with no value set, or 0, the terminal does not sag", the closed-form 9 V / 10 ohm / 90 ohm = 8.1 V case, the CR2032 15 ohm / 5 ohm = 0.75 V case, the open-circuit, short-circuit and property-field tests.
- `src/__tests__/powerCards.test.ts` - "battery-18650: the + pin sits at 3.6 V with the - pin as the reference, at 1 kohm and at 1 ohm (no internal resistance, no sag)".
- `src/__tests__/powerCards.test.ts` - "the voltage prop sets the source: a 9 V battery set to 7.2 V gives 7.2 V".
- `src/__tests__/powerCards.test.ts` - "capacityMah does not change the electrical result (no depletion): 3 frames or 100 frames read the same".
- `src/__tests__/powerCards.test.ts` - "battery-18650: Panasonic NCR18650B, 3.6 V nominal and 3350 mAh typical (the sheet it links), not 3.7 V and 2600 mAh".

## Known limits

- `internalResistanceOhm` below 1 mohm is simulated as 1 mohm (numerical floor). A battery with a resistance set and its terminals shorted keeps the short-circuit warning and delivers V divided by that resistance.

- No state of charge, no sag under load unless you set `internalResistanceOhm` yourself (the sheet prints no internal resistance; it has discharge curves by rate and temperature), no protection circuit, no current limit and no charging model.
- A user can set `voltage` to 3.7 V and get a 3.7 V source; the default is the sheet's 3.6 V nominal.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
