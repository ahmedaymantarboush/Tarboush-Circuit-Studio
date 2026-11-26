# Validation card: Digital Multimeter (DC voltage)

## Part

- Catalog kind: `multimeter-node`
- Catalog name and part number: Digital Multimeter (DC voltage), DMM-PRO.
- Pins in the catalog: VPLUS (label V/Ω (+)), COM (label COM (-)).

## Accuracy label

`ideal`

## Sources

- No datasheet: this is a simulator instrument, not a purchasable part. The catalog link (Wikipedia) is a concept reference only. The instrument reads the solved node voltage, so its accuracy is the solver's accuracy for the circuit around it; no number in this card comes from a page.

## Model

The meter shows V+ minus COM, the difference of the solved voltages of the two nets, in volts with 2 decimals; leads swapped read negative. It adds nothing to the circuit. A lead with no wire on it makes it show `open`, decided from the wiring: the solver treats the COM pin (type gnd) as ground even when unwired, so without this an open COM would show V+ as if grounded. It measures DC voltage only: the catalog name used to say V / I / Ω, but there is no current or resistance mode, so the name, description and spec were corrected (the spec said 4.5 digits, the display has 2 decimals). `ideal`.

## Test cases

- `src/__tests__/probeCards.test.ts` - "catalog entries say what the parts do", "multimeter-node" (+2.5, -2.5 and 5 V readings, no load: source current stays 0.25 mA), "probeReading, fed by the real solver" (unwired probe, COM unwired, V+ unwired, 0 V is not open; floating cases are it.fails).

## Known limits

- Voltage only: no current (ammeter in series) and no resistance mode, no AC.
- The pin label still reads V/Ω (+) on the part.
- A lead wired to a floating net (no DC path to ground) reads 0.00 V, not `open` (ledger: probe-floating-net-reads-zero; two `it.fails` tests).
- No range limit, no resolution, no noise, no input impedance (a real DMM or scope input is about 10 Mohm).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
