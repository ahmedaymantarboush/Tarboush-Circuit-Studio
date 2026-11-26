# Validation card: 5V Push-Pull Solenoid

## Part

- Catalog kind: `solenoid-5v`
- Manufacturer and part number: Adafruit Mini Push-Pull Solenoid 5V, product 2776 (catalog part number SOL-5V).
- Package / dimensions source: none used. The product page gives a 20 mm long body; it is not modelled.

## Accuracy label

`generic-model`

## Sources

- Mini Push-Pull Solenoid 5V product page, Adafruit, https://www.adafruit.com/product/2776, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json. Read from the page text, "Technical Details": rated voltage 5 V, current 1.1 A at DC 5 V, DC resistance 4.5 +/- 5 percent ohm, throw 3 mm / 80 g at 5 V. The page's driver diagram image was not opened.

## Model

A fixed 4.5 ohm resistor between A and B (`SOLENOID_R_OHM` in `src/simulation/spiceSolver.ts`). It is the page's DC resistance, so at 5 V the model draws 5/4.5 = 1.11 A, which matches the page's 1.1 A. The reported supply current is the same V/R. The part has no `rpm`.
Above 5.25 V (the 5 V rating plus 5 percent, a margin of my choosing since the page gives no maximum) the warning `solenoid-overvoltage-<id>` says the coil would overheat and gives the current multiple of the rated 1.1 A.

## Test cases

- `src/__tests__/motorTelemetry.test.ts` - "solenoid uses its own DC resistance, 4.5 ohm (Adafruit 2776 page: 4.5 +/- 5 percent ohm, 1.1 A at 5 V): 5 V gives 5/4.5 = 1111 mA, 12 V gives 2667 mA".
- `src/__tests__/motorTelemetry.test.ts` - "the solved circuit uses the same 4.5 ohm: 5 V through 1 ohm into the solenoid leaves 5 x 4.5/5.5 = 4.09 V across it".
- `src/__tests__/motorTelemetry.test.ts` - "solenoid warns above its 5 V rating plus 5 percent (5.25 V), not at 5 V or 5.2 V".
- `src/__tests__/flyback.test.ts` - "solenoid on a MOSFET drain with no diode warns" (static flyback check).

## Known limits

- DC resistance only: no coil inductance, no force or plunger position, no heating, no warm-up. The 4.5 ohm tolerance of 5 percent is not modelled.
- The catalog spec Force 0.8 N is not modelled. The page gives 80 g at 3 mm throw, which is about 0.78 N, but this card does not check that conversion against the part.
- The 5.25 V warning threshold is a choice, not a datasheet value.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
