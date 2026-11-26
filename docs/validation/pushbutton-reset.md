# Validation card: Push Button (Reset)

## Part

- Catalog kind: `pushbutton-reset`
- Catalog name and part number: Push Button (Reset), SW-RESET-PTS125 (it was SW-RESET-6X6, which does not match the sheet below: the PTS125 is a 12 mm series).
- Pins in the catalog: A (label RST), B (label GND). The sheet text does not say which legs of the four-leg switch are paired, so the two-pin symbol is a simplification and the leg-to-pin mapping is UNVERIFIED.

## Accuracy label

`ideal`

## Sources

- CTS PTS125 series datasheet, https://www.farnell.com/datasheets/3743015.pdf, proprietary-own, opened 2026-11-26 via the Farnell copy (the ckswitches.com URL returns Access Denied, not a PDF) (listed in `docs/ledgers/sources.json`). Read: contact arrangement 1 make contact, SPST N.O., momentary; max voltage 12 VDC; max current 50 mA; contact resistance below 100 mohm; insulation resistance above 100 Mohm; bounce time below 5 ms; operating force options 130, 180, 250, 350 gf with travel 0.20, 0.25, 0.30, 0.35 mm.

## Model

Electrically the `pushbutton` behaviour: `pressed` joins A and B into one net in the solver, otherwise they are unconnected; a closed contact is a perfect short. On top of that the simulation engine resets a board on the rising edge of `pressed` when a wire joins pin A or B to that board's RST, RESET or EN pin (`pollResetButtons` in `src/simulation/simulationEngine.ts`): the board restarts with fresh CPU state, the serial log is kept and a `--- RESET ---` line is added. Holding the button does not reset again. `ideal`.

## Test cases

- `src/__tests__/resetButton.test.ts` - "catalog: pins A (RST) and B (GND), the pushbutton behaviour, and the CTS PTS125 12 V / 50 mA rating".
- `src/__tests__/resetButton.test.ts` - "pressing the button wired to RESET / RST resets the board once per press" (Uno and ESP32-S3 N16R8), "wired to a pin that is not RST / RESET / EN (D2), or not wired at all, it does not reset the board".
- `src/__tests__/resetButton.test.ts` - "electrically a closed contact" (0 V pressed, 5 V released on a 10 k pull-up) and the ESP32-CAM known-gap test.

## Known limits

- No contact resistance (sheet below 100 mohm), no bounce (below 5 ms), no load rating check (12 VDC, 50 mA).
- The reset is found from the wire between the button and the board pin only: a button wired to RST through a net with another part in between does not reset the board.
- A plain pushbutton wired to RST does not reset the board in the engine (only this part kind does); electrically it still pulls the net low.
- The AI-Thinker ESP32-CAM catalog board has no RST, RESET or EN pin, so this button cannot be wired to it.
- Leg-to-pin mapping of the four-leg switch is unverified. Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
