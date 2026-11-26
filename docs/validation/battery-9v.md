# Validation card: 9 V Alkaline Battery

## Part

- Catalog kind: `battery-9v`
- Manufacturer and part number: Energizer 522 (ANSI 1604A, IEC 6LR61)
- Package / dimensions source: The simulator draws a two-pin symbol (+, -) only; no package drawing is used.

## Accuracy label

`ideal`

## Sources

Energizer 522 product datasheet, form 522GL1019, https://data.energizer.com/pdfs/522.pdf (opened, page 1 of 1, 2026-11-26; in `docs/ledgers/sources.json`). Read: nominal voltage 9.0 V, alkaline Zn/MnO2, operating temperature -18 C to 55 C, capacity bar chart "continuous discharge to 4.8 V at 21 C": about 600, 560 and 440 mAh at 10, 25 and 50 mA. The sheet prints no capacity numbers; these are chart readings, good to about 30 mAh.

## Model

An ideal voltage source of the `voltage` prop between pin A (+) and pin B (-): a source row in the MNA matrix (`power-vcc` in `src/simulation/spiceSolver.ts`), with pin B as the reference. By default no internal resistance, so no voltage sag under load; the optional `internalResistanceOhm` property (user-supplied, default 0, in ohms, no sheet value is built in) puts that resistance in series with the source, no temperature effect, no discharge curve and no depletion. `capacityMah` is a catalog number used only for the battery life estimate text in the bottom dock; it does not change any solved value. The catalog `capacityMah` 550 is a chart reading between the 25 mA bar (about 560) and the 50 mA bar (about 440); it is not a printed sheet number.

## Test cases

- `src/__tests__/batteryInternalResistance.test.ts` - "with no value set, or 0, the terminal does not sag", the closed-form 9 V / 10 ohm / 90 ohm = 8.1 V case, the CR2032 15 ohm / 5 ohm = 0.75 V case, the open-circuit, short-circuit and property-field tests.
- `src/__tests__/powerCards.test.ts` - "battery-9v: the + pin sits at 9 V with the - pin as the reference, at 1 kohm and at 1 ohm (no internal resistance, no sag)".
- `src/__tests__/powerCards.test.ts` - "the voltage prop sets the source: a 9 V battery set to 7.2 V gives 7.2 V".
- `src/__tests__/powerCards.test.ts` - "capacityMah does not change the electrical result (no depletion): 3 frames or 100 frames read the same".
- `src/__tests__/powerCards.test.ts` - "battery-9v: Energizer 522, 9.0 V nominal, capacity chart reading about 550 mAh".

## Known limits

- `internalResistanceOhm` below 1 mohm is simulated as 1 mohm (numerical floor). A battery with a resistance set and its terminals shorted keeps the short-circuit warning and delivers V divided by that resistance.

- A real 9 V alkaline cell has an internal resistance of several ohms that grows as it discharges, and its voltage falls toward 4.8 V at end of life. None of this is modelled. Set `internalResistanceOhm` yourself to model a sag; no sheet value is built in (the Energizer 522 sheet prints none).
- Capacity depends on the drain (about 600 mAh at 10 mA, 440 mAh at 50 mA, chart reading); the estimator text uses one number.
- No current limit and no fault: a 1 ohm load draws 9 A without a warning.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
