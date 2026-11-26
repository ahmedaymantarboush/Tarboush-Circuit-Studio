# Validation card: CR2032 3V Coin Cell

## Part

- Catalog kind: `battery-cr2032`
- Manufacturer and part number: Energizer CR2032 (lithium, IEC CR2032)
- Package / dimensions source: The simulator draws a two-pin symbol (+, -) only; no package drawing is used.

## Accuracy label

`ideal`

## Sources

Energizer CR2032 product datasheet, form 2032NA0618, https://energizer.com/wp-content/uploads/2025/01/cr2032.pdf (opened, page 1 of 1, 2026-11-26; in `docs/ledgers/sources.json`). The catalog used to link https://data.energizer.com/pdfs/cr2032.pdf, which returns 404. Read: nominal voltage 3.0 V, typical capacity 235 mAh to 2.0 V (15 kohm, 21 C), 0.19 mA drain at 2.9 V, pulse test 400 ohm about 6.8 mA at 2.7 V, an internal resistance curve against capacity.

## Model

An ideal voltage source of the `voltage` prop between pin A (+) and pin B (-): a source row in the MNA matrix (`power-vcc` in `src/simulation/spiceSolver.ts`), with pin B as the reference. By default no internal resistance, so no voltage sag under load; the optional `internalResistanceOhm` property (user-supplied, default 0, in ohms, no sheet value is built in) puts that resistance in series with the source, no temperature effect, no discharge curve and no depletion. `capacityMah` is a catalog number used only for the battery life estimate text in the bottom dock; it does not change any solved value. The catalog capacity was 225 mAh; the sheet says 235 mAh typical, so it is now 235.

## Test cases

- `src/__tests__/batteryInternalResistance.test.ts` - "with no value set, or 0, the terminal does not sag", the closed-form 9 V / 10 ohm / 90 ohm = 8.1 V case, the CR2032 15 ohm / 5 ohm = 0.75 V case, the open-circuit, short-circuit and property-field tests.
- `src/__tests__/powerCards.test.ts` - "battery-cr2032: the + pin sits at 3 V with the - pin as the reference, at 1 kohm and at 1 ohm (no internal resistance, no sag)".
- `src/__tests__/powerCards.test.ts` - "the voltage prop sets the source: a 9 V battery set to 7.2 V gives 7.2 V".
- `src/__tests__/powerCards.test.ts` - "capacityMah does not change the electrical result (no depletion): 3 frames or 100 frames read the same".
- `src/__tests__/powerCards.test.ts` - "battery-cr2032: 3.0 V nominal, 235 mAh typical to 2.0 V (not 225), the live Energizer sheet link".

## Known limits

- `internalResistanceOhm` below 1 mohm is simulated as 1 mohm (numerical floor). A battery with a resistance set and its terminals shorted keeps the short-circuit warning and delivers V divided by that resistance.

- Visual note, not a sheet value: the pulse chart on the Energizer sheet draws the IR curve at roughly 10 to 20 ohm for the first ~150 mAh and rising steeply past ~175 mAh; the sheet prints no number, so none is built in. Set `internalResistanceOhm` yourself to model a sag.
- The sheet shows an internal resistance that grows with the capacity used and a voltage that falls toward 2.0 V; neither is modelled, so a pulse load does not sag the supply as the real cell does.
- The 235 mAh is for a 15 kohm load; heavier drains give less. The estimator text uses one number.
- No current limit and no fault for loads far above what a coin cell can deliver.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
