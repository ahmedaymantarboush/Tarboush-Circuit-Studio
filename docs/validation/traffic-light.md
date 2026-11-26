# Validation card: Traffic Light LED Module

## Part

- Catalog kind: `traffic-light`
- Catalog name and part number: Traffic Light LED Module, TRAFFIC-3LED (generic module name; no manufacturer part).
- Pins in the catalog: GND, R, Y, G. The ids are the catalog's; the module pin order is not on any opened sheet and is UNVERIFIED.

## Accuracy label

`generic-model`

## Sources

- LED junction points: the catalog's `led-red` (1.85 V), `led-yellow` (1.95 V) and `led-green` (2.0 V), each at the solver's 15 mA reference, from the Kingbright sheets recorded on those parts' cards (WP7113ID https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf, opened 2026-11-26: red VF 1.9 typ / 2.3 max at 10 mA, DC forward current 30 mA; WP7113YD and WP7113GD on docs/validation/led-yellow.md and led-green.md). The catalog link for this module is the red WP7113ID sheet; it describes a single red LED, not a module.
- **The series resistor is not from any source.** The catalog said "Built-in 330 ohm"; no opened page supports it, no module datasheet was found. It is a declared module assumption (`TRAFFIC_R_OHM`, 330 ohm), and the catalog spec now reads `330Ω per LED (assumed, no sheet)`.

## Model

Each of R, Y and G is a series resistor (330 ohm, assumed) from the pin to an internal node, then a Shockley LED junction (ideality 2, the same LED point as a plain LED) from that node to the module GND pin. The LEDs are solved with the circuit: the pin current, the LED drop and the supply total are real solver results (`RMa`, `YMa`, `GMa` in the telemetry; each channel adds its current to the total). A channel reports on (`redOn`, `yellowOn`, `greenOn`) above 5% of the 15 mA reference, the display rule of a plain LED. The earlier model had no current at all: a pin above 1.8 V simply read on, with no load on the pin and nothing added to the supply total.

## Test cases

- `src/__tests__/trafficLight.test.ts` - pins and the assumed-resistor spec text; the junction voltages equal the catalog values of led-red, led-yellow and led-green.
- `src/__tests__/trafficLight.test.ts` - each channel at 5 V and 3.3 V against the closed form V = I x 330 + Vj(I) (within 0.05 mA), channels independent, 1.8 V on a pin is off with under 0.5 mA, all three lit adds the sum of the currents to the supply total, GND-only wiring raises no floating-subnet fault, no-GND wiring lights nothing.

## Known limits

- The 330 ohm resistor is an assumption, not a sheet figure. Real modules vary (and some have no resistor, or one shared resistor).
- Yellow and green use the plain-LED points of the catalog, which are sheet typical values for those LED parts, not a measurement of any traffic-light module.
- No overcurrent fault (the module has a resistor, and a pin at 5 V gives about 9 mA), no brightness scale beyond the on/off rule above.
- Pin order and the shared-GND wiring of the module are UNVERIFIED.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending Security (solver change) and QA, date: 2026-11-26
