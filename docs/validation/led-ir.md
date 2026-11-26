# Validation card: IR Emitter LED (940nm)

## Part

- Catalog kind: `led-ir`
- Manufacturer and part number: Kingbright WP7113F3C, T-1 3/4 (5 mm) GaAs infrared emitting diode, Spec DSAF8808 Rev V.11A (11/19/2024).
- Package / dimensions source: the same datasheet, page 1 drawing, 5 mm round lamp. Pin A is the anode and pin K the cathode (catalog `ledPins`).
- Part choice: the catalog had no part number (`LED-IR`) and linked the red WP7113ID sheet for every colour. This card names the WP7113F3C as the part (visible judgment call) and the catalog now shows it.

## Accuracy label

`generic-model`

## Sources

- Kingbright WP7113F3C datasheet, https://www.kingbrightusa.com/images/catalog/SPEC/WP7113F3C.pdf (listed in `docs/ledgers/sources.json`). Pages 1 and 2 were opened: electrical and optical characteristics, absolute maximum ratings.
- Values read: peak wavelength 940 nm (IF 20 mA); VF typ 1.2 V and max 1.6 V at IF 20 mA (+/-0.1 V); IR max 10 uA at VR 5 V; DC forward current 50 mA; peak forward current 1.2 A; power dissipation 90 mW; reverse voltage 5 V.
- The earlier catalog Vf was 1.3 V and had no current limit (the solver default 40 mA is below this part's 50 mA).

## Model

A Shockley junction (`junctionList` in `src/simulation/spiceSolver.ts`) with ideality factor 2, pinned through the catalog point `forwardVoltage` 1.2 V at 15 mA (the sheet typical VF, which the sheet gives at 20 mA), then solved exactly. At the sheet test current the curve is within about 0.02 V of the sheet typical value, inside the sheet band of +/-0.1 V. The 15 mA reference current is the solver's LED default, not a sheet number. The `led-overcurrent-<id>` warning fires above `maxCurrentMa` 50 mA, the sheet DC forward current. Brightness is current / 15 mA, capped at 1, a display value only.

Solver fix in the same commit: the junction saturation current had a floor of 1e-24 A, which bent the curve for any LED above about 2.7 V (blue, white and UV read about 2.67 V at 15 mA whatever their Vf). The floor is now 1e-60 A. The earlier blue (3.0 V) and white (3.1 V) were affected too. With the lower floor the old exponent clamp (80) capped the curve of the high-VF LEDs below a hard supply (the UV part did not converge at 24 V through 1 ohm), so each LED junction now clamps at (calibration VF)/nVt + ln(1e8), with nVt = 2 x 25.85 mV,: the curve reaches 1e8 times the 15 mA reference (about 1.5e6 A) before it flattens. Above that the solver reports non-convergence instead of a result. Swept 864 circuits (8 LED kinds, 9 supplies from 1.5 V to 1000 V, 6 resistors from 0.1 ohm to 1 Mohm, both polarities): no NaN or Inf and no non-convergence, same as the old floor.

## Test cases

- `src/__tests__/ledColorsCard.test.ts`, suite titled `led-ir against WP7113F3C` (one `describe.each` row per colour, so the title is filled from the table): "forward voltage at the sheet test current sits inside the typical band (typ +/- 0.1 V) and under the sheet maximum".
- `src/__tests__/ledColorsCard.test.ts`, same suite: "catalog shows the sheet part number, link, DC limit and peak wavelength".
- `src/__tests__/ledColorsCard.test.ts`, same suite: "overcurrent warning follows the sheet DC limit: 15 percent above warns, 15 percent below does not".
- `src/__tests__/ledColorsCard.test.ts`, suite titled `hard drive (24 V and 100 V through 1 ohm, 1000 V through 0.1 ohm)`: "led-ir at 24 V through 1 ohm converges with a finite anode voltage under 8 V" (and the same title with 100 V through 1 ohm and 1000 V through 0.1 ohm).

## Known limits

- **PWM dimming is wrong.** A PWM pin is solved as a DC source at VCC x duty, so an LED with a high forward voltage (green, blue, white, about 3.2 V) reads dark below roughly 60 to 65 percent duty, while hardware shows it dim (average current is about duty x the on-state current). Red and other low-forward-voltage LEDs are less affected. Known gap `pwm-average-dc-source` in `docs/ledgers/known-gaps.json`.
- The forward curve is a fit through one point (the sheet typical VF). No temperature coefficient, no wavelength shift, no luminous intensity in mcd, no capacitance.
- Power dissipation, peak forward current (its pulse conditions were not recorded here) and reverse voltage 5 V are not checked; reverse breakdown is not modelled.
- Warning text says the current exceeds the limit; it does not claim damage.
- Earlier catalog values for this part: 1.3 V; they were replaced by the sheet values above.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
