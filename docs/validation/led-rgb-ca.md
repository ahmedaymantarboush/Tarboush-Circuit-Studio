# Validation card: RGB LED (Common Anode)

## Part

- Catalog kind: `led-rgb-ca`
- Manufacturer and part number: China Young Sun LED YSL-R596CR3G4B5C-C10 (5 mm round, water clear, red/green/blue chips, common anode).
- Package / dimensions source: the sheet's mechanical drawing is not read for this card; the simulator draws a four-pin symbol.
- Pins in the catalog: R, G, B and VCC (COM +). The sheet text has no pin table, so the pin order (R, common, G, B) is the catalog's and is not checked against the sheet. A retailer note found while searching says older SparkFun units had green and blue swapped on pins 3 and 4. Not verified here.

## Accuracy label

`generic-model`

## Sources

- Young Sun YSL-R596CR3G4B5C-C10 datasheet, https://uelectronics.com/wp-content/uploads/2018/02/Led-RGB-Catodo-comun-YSL-R596CR3G4B5C-C10.pdf (opened, 2026-11-26; listed in `docs/ledgers/sources.json`). Read: VF at IF 20 mA red 2.0 V typ (1.8 min, 2.2 max), green 3.2 V typ (3.0 to 3.4), blue 3.2 V typ (3.0 to 3.4); the note "keep the input current below 20 mA". The previous catalog link (cdn.sparkfun.com) returns an HTML page, not a datasheet.
- No common anode sheet was opened. The catalog linked the common cathode sheet for this part; the same VF values are assumed for a common anode part (inferred, not read from a source).

## Model

Three LED junctions (Shockley), one per colour, from the colour pin to the common pin (VCC), anode on the common pin. Each junction passes through the sheet typical VF at 20 mA (`vfR` 2.0, `vfG` 3.2, `vfB` 3.2, `vfCurrentMa` 20). The slope n = 2.0 is an assumption (same as the other LEDs; the sheet has no I-V curve). The colour value of each channel is its solved current over 20 mA, clamped to 0..255. The part draws current from the circuit (before this card it only read pin voltages and drew none, so a channel wired straight to 5 V looked fine). A channel above 20 mA raises `led-overcurrent-<id>-<R|G|B>`.

## Test cases

- `src/__tests__/rgbLedCard.test.ts` - VF curve per colour at 1 kohm and 150 ohm within 3 mV, common cathode and common anode; current drawn; colour state from current (not the old voltage/3); saturation at 255; instance Vf props; overcurrent at 20.5 mA and not at 19.97 mA; a sweep of 0.01 ohm to 1 Mohm and 0 to 24 V on all three channels for finite values.

## Known limits

- **PWM dimming is wrong.** A PWM pin is solved as a DC source at VCC x duty, so an LED with a high forward voltage (green, blue, white, about 3.2 V) reads dark below roughly 60 to 65 percent duty, while hardware shows it dim (average current is about duty x the on-state current). Red and other low-forward-voltage LEDs are less affected. Known gap `pwm-average-dc-source` in `docs/ledgers/known-gaps.json`.
- Vf is the sheet typical at 20 mA; the sheet allows 1.8 to 2.2 V (red) and 3.0 to 3.4 V (green, blue) and the model does not vary it.
- n = 2.0 is assumed. At currents far from 20 mA the voltage is an extrapolation.
- Brightness is linear in current. Real luminous intensity (sheet: red 800, green and blue in the thousands of mcd) differs per colour and is not modelled; the colour value does not reflect it.
- Colour mixing on screen is the three channel values only. Wavelength and the viewing angle are not modelled.
- 20 mA is both the test current and the overcurrent limit; the absolute maximum current table of the sheet was not legible in the text extraction.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
