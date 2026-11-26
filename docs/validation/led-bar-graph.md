# Validation card: 10-Segment LED Bar Graph

## Part

- Catalog kind: `led-bar-graph`
- Manufacturer and part number: Broadcom HDSP-4830, 10-element bar graph array, red AlInGaP (family data sheet AV02-1798EN, 8 July 2024, which also covers HDSP-4840 yellow, HDSP-4850 green, HDSP-4832/4836 multicolour and HLCP-J100 deep red).
- Package / dimensions source: the same data sheet, package drawing and internal circuit diagram on pages 1 and 2. 20 pins.
- Pinout (sheet): pins 1 to 10 are the anodes of segments a to j; pins 20 down to 11 are the cathodes of segments a to j (segment a: anode pin 1, cathode pin 20; segment j: anode pin 10, cathode pin 11). Catalog pins `A1`..`A10` and `K1`..`K10` are segments a..j in that order.
- Part choice: the catalog said HDSP-4830 but described "G/Y/R", gave 10 anodes and one shared GND pin, and had no solver model. The HDSP-4830 is the red single-colour part; the other colours of the family are separate part numbers and are not in the catalog.

## Accuracy label

`generic-model`

## Sources

- Broadcom HDSP-4830 family data sheet, https://docs.broadcom.com/doc/AV02-1798EN (listed in `docs/ledgers/sources.json`). Pages 1 to 4 were opened: description, package drawing, internal circuit, absolute maximum ratings, electrical and optical characteristics.
- Values read for HDSP-4830 (red): forward voltage per LED typ 2.05 V and max 2.5 V at IF = 20 mA (tolerance +/-0.1 V); peak wavelength 631 nm, dominant 622 nm; luminous intensity typ 8.40 mcd at 10 mA; DC forward current per LED 30 mA; peak forward current 90 mA (10 percent duty, 1 kHz); power dissipation per LED 75 mW; reverse voltage 3.0 V.

## Model

Ten independent Shockley junctions (`junctionList` in `src/simulation/spiceSolver.ts`, ids `<part>:s1`..`<part>:s10`), one per segment from `A<n>` to `K<n>`, ideality factor 2, pinned through `forwardVoltage` 2.05 V at 15 mA (the sheet typical VF is at 20 mA; the curve gives about 2.07 V there, inside +/-0.1 V). The 15 mA reference current is the solver's LED default, not a sheet number. Telemetry `componentStates[<id>].segments` is an array of ten `{ currentMa, brightness, lit }` entries; the `led-overcurrent-<id>-<n>` warning fires per segment above `maxCurrentMa` 30 mA, the sheet DC current per LED. Every segment current counts in the supply total. The same per-junction exponent clamp as the LED colours applies.

Segment pins are never reported as floating subcircuits: a bar normally drives fewer than ten segments, so an unused segment is a normal state, and this also hides a segment whose resistor goes nowhere.

The SPICE export writes ten diodes per bar, one per segment, all naming the model `D_HDSP_4830`. No `.model` line is written for it (no sheet value is invented): the file ends with a comment naming the models that are missing, and they must be added before simulating. The exporters no longer put user text into netlist syntax (generated designators and net names, one-line comment text, bounded numbers, escaped KiCad strings and CSV cells); tests are in `src/__tests__/exportInjection.test.ts`.

## Test cases

- `src/__tests__/ledBarCard.test.ts` - "pins follow the sheet: ten anodes A1..A10 and ten separate cathodes K1..K10, no shared GND pin (20 pins)".
- `src/__tests__/ledBarCard.test.ts` - "one segment: 5 V, 150 ohm, A3 to K3 to ground gives the sheet band VF 2.05 V +/- 0.1 V and the matching current".
- `src/__tests__/ledBarCard.test.ts` - "segments are independent: A1 and A10 lit with their own cathodes, A5 driven with K5 left open stays dark".
- `src/__tests__/ledBarCard.test.ts` - "the supply total counts the lit segments only: two segments at about 20 mA each read about 40 mA".
- `src/__tests__/ledBarCard.test.ts` - "overcurrent follows the sheet 30 mA DC limit per segment: 22 ohm (about 130 mA) warns, 150 ohm (about 20 mA) does not".
- `src/__tests__/ledBarCard.test.ts` - "a lit segment with a ground return raises no floating-subcircuit fault".
- `src/__tests__/ledBarCard.test.ts` - "a hard drive (24 V through 1 ohm into one segment) converges and keeps the anode under 8 V".
- `src/__tests__/ledBarCard.test.ts` - "a segment with a 3.8 V forward voltage prop (a different LED colour) also survives 24 V through 1 ohm: the exponent clamp follows the calibration point".
- `src/__tests__/ledBarCard.test.ts` - "a segment conducts DC like an LED: a node reached only through the segment (K2 into a dead-end resistor) is not called floating, same as led-red".
- `src/__tests__/ledBarCard.test.ts` - "a saved project that wired the old shared GND pin loads with a loud notice and a simulation warning (the wire is kept, nothing is silently dropped)".
- `src/__tests__/ledBarCard.test.ts` - "a project without the old pin gets neither the notice nor the warning".
- `src/__tests__/ledBarCard.test.ts` - "catalog: HDSP-4830, the Broadcom sheet link, 30 mA DC per segment, 631 nm red".

## Known limits

- The catalog pin set changed: the old shared `GND` pin is gone, and the part now has `K1`..`K10`. A saved project that wired the bar's `GND` pin keeps the wire (nothing is dropped) but now gets a load notice naming the wire and a `led-bar-old-gnd-<id>` simulation warning; the wire has to be moved to the segment cathodes by hand.
- The canvas does not draw the lit segments yet; the state is in telemetry only (`segments`). This is a display gap, not a model gap.
- Only the red HDSP-4830 is modelled. The yellow, green and multicolour parts of the family have other VF values and limits.
- The forward curve is a fit through one point. No temperature derating (the sheet derates DC current with temperature), no luminous intensity, no reverse breakdown (reverse voltage 3 V is not checked), no peak current or power dissipation check.
- Warning text says the current exceeds the limit; it does not claim damage.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
