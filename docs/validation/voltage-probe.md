# Validation card: Live Voltage Test Probe

## Part

- Catalog kind: `voltage-probe`
- Catalog name and part number: Live Voltage Test Probe, PROBE-V.
- Pins in the catalog: IN (label PROBE).

## Accuracy label

`ideal`

## Sources

- No datasheet: this is a simulator instrument, not a purchasable part. The catalog link (Wikipedia) is a concept reference only. The instrument reads the solved node voltage, so its accuracy is the solver's accuracy for the circuit around it; no number in this card comes from a page.

## Model

The probe shows the solved voltage of the net its IN pin is on, relative to ground, in volts with 2 decimals. It adds nothing to the circuit (no load), so the source current and every other node are the same with and without it. A probe pin with no value shows `open` instead of 0.00 V: an unwired pin, or a pin on a net with no DC path to ground. The solver leaves such pins out of the node voltages, and instrument pins are not exempt from that check (`probeReading`). A real 0 V is a present value and reads 0.00 V. `ideal`.

## Test cases

- `src/__tests__/probeCards.test.ts` - "catalog entries say what the parts do", "voltage-probe" (2.5 V on a 10 k divider, no load, 48 V reads 24 V), "probeReading, fed by the real solver" (unwired probe, COM unwired, V+ unwired, floating net, floating resistor with both leads, 0 V is not open; no floating-subnet warning for an unwired lead).

## Known limits

- The catalog once claimed a range of 0 V to 36 V; the probe has no limit (tested with a 48 V source), so the spec now says so.
- No range limit, no resolution, no noise, no input impedance (a real DMM or scope input is about 10 Mohm).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
