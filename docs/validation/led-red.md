# Validation card: Red LED (5mm)

## Part

- Catalog kind: `led-red`
- Manufacturer and part number: Kingbright WP7113ID, T-1 3/4 (5 mm) high efficiency red (GaAsP/GaP) diffused lamp, Spec DSAF0012 Rev V.14A.
- Package / dimensions source: same datasheet, page 1 drawing. Pin A is the anode and pin K the cathode.

## Accuracy label

`generic-model`

## Sources

- Kingbright WP7113ID datasheet, https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf (listed in `docs/ledgers/sources.json`). Pages 1 and 2 were opened: electrical and optical characteristics and absolute maximum ratings.
- Values read: VF typ 1.9 V and max 2.3 V at IF = 10 mA (note: +/-0.1 V); peak wavelength 627 nm; dominant 617 nm; IR max 10 uA at VR = 5 V; DC forward current 30 mA; peak forward current 160 mA (1/10 duty, 0.1 ms); power dissipation 75 mW; reverse voltage 5 V.

## Model

A Shockley junction (`junctionList` in `src/simulation/spiceSolver.ts`) with ideality factor 2, pinned through the catalog point `forwardVoltage` 1.85 V at 15 mA, then solved exactly. At 10 mA this gives about 1.83 V, inside the datasheet typical band 1.9 V +/- 0.1 V. The 1.85 V at 15 mA point is a generic value, not a datasheet number. Brightness is current / 15 mA, capped at 1, and is a display value only. The catalog spec text shows 30 mA DC and 627 nm, and the part's default `maxCurrentMa` is 30, so the `led-overcurrent-<id>` warning fires above the datasheet DC limit. The other colours have their own cards and sheets (`led-green.md` and so on).

## Test cases

- `src/__tests__/ledRedCard.test.ts` - "forward voltage at 10 mA sits inside the datasheet typical band 1.9 V +/- 0.1 V (and under the 2.3 V maximum)".
- `src/__tests__/ledRedCard.test.ts` - "catalog spec shows the datasheet 30 mA DC limit and 627 nm peak, not 20/35 mA and 630 nm".
- `src/__tests__/ledRedCard.test.ts` - "overcurrent warning follows the 30 mA datasheet limit: 22 ohm (about 143 mA) warns, 120 ohm (about 26 mA) does not".
- `src/__tests__/golden/circuits.test.ts` - "LED + 220 ohm from 5 V (catalog led-red Vf 1.85 V): current within 10 percent of (5-1.85)/220 = 14.3 mA".

## Known limits

- **PWM dimming is wrong.** A PWM pin is solved as a DC source at VCC x duty, so an LED with a high forward voltage (green, blue, white, about 3.2 V) reads dark below roughly 60 to 65 percent duty, while hardware shows it dim (average current is about duty x the on-state current). Red and other low-forward-voltage LEDs are less affected. Known gap `pwm-average-dc-source` in `docs/ledgers/known-gaps.json`.
- The forward curve is a fit through one generic point. No temperature coefficient (datasheet -1.9 mV/C), no wavelength shift, no luminous intensity in mcd.
- Power dissipation (75 mW), peak current (160 mA) and reverse voltage (5 V) are not checked; reverse breakdown is not modelled.
- Warning text says the current exceeds the limit; it does not claim damage.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
