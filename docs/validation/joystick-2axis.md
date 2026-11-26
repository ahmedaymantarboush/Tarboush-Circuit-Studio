# Validation card: 2-Axis Analog Thumb Joystick

## Part

- Catalog kind: `joystick-2axis`
- Catalog name and part number: 2-Axis Analog Thumb Joystick, KY-023.
- Pins in the catalog: GND, VCC (label +5V), VRX, VRY, SW. The order follows the Components101 pin table (1 Gnd, 2 +5v, 3 VRx, 4 VRy, 5 SW).

## Accuracy label

`generic-model`

## Sources

- Components101 joystick module page, https://components101.com/modules/joystick-module, proprietary-own, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: pin table, operating voltage 5 V, two independent 10 k potentiometers (one per axis), SW is connected to a push button internally. The page links a module datasheet that was not opened. It does not say which level SW takes when pressed or whether the button goes to GND.

## Model

Two 10 kohm potentiometers, each stamped across VCC and GND with the wiper at VRX or VRY. The `x` and `y` props (0 to 1, default 0.5) set the wiper position and are clamped to 0.001 to 0.999 so neither half is 0 ohm. The outputs are real divider outputs: they follow the supply voltage and load (a 10 kohm load from VRX to GND at the centre gives 2 V at 5 V supply), and with VCC unwired they sit at 0 V. The push button (`pressed` prop) shorts SW to GND while pressed and leaves it undriven otherwise, so a firmware that reads SW needs a pull-up. **The button polarity (to GND) is UNVERIFIED**: the page only says it is a push button. Earlier versions drove VRX, VRY and SW as ideal 3.3 V-scaled sources whatever the supply; that is removed.

## Test cases

- `src/__tests__/joystickCard.test.ts` - pin order and labels, spec carries 5 V and 10k, classifier level electrical.
- `src/__tests__/joystickCard.test.ts` - "centre: VRx and VRy are half the supply", "the axes are independent", "the output follows the supply" (1.65 V at 3.3 V), full deflection at the clamp, "the wiper is a real divider" (10 kohm load gives 2 V), "unpowered ... 0 V".
- `src/__tests__/joystickCard.test.ts` - SW released with a 10 k pull-up reads 5 V, pressed reads 0 V, released with nothing attached is not driven.

## Known limits

- The 10 kohm value is the page's nominal; no tolerance, no non-linearity, no centre dead zone, no mechanical travel curve (the position is the prop).
- SW polarity UNVERIFIED (see above); no bounce.
- Supply range: the page says 5 V; nothing stops a different supply and no fault is raised.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending Security (solver change) and QA, date: 2026-11-26
