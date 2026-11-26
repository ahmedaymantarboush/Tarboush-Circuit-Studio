# Validation card: MQ-135 Air Quality Sensor

## Part

- Catalog kind: `mq135-air`
- Manufacturer and part number: Hanwei MQ-135 sensor (catalog part number MQ-135)
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, GND, DO, AO. The module pin order is not on the sensor sheet (it has a 6-pin sensor, not the 4-pin module), so the order is unverified.

## Accuracy label

`ideal`

## Sources

- MQ-135 technical data (copy on olimex.com), https://www.olimex.com/Products/Components/Sensors/Gas/SNS-MQ135/resources/SNS-MQ135.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): Vc 5 V, heater 5 V, 33 ohm +-5 percent, under 800 mW; detecting scope NH3 10-300 ppm, benzene 10-1000 ppm, alcohol 10-300 ppm. CO2 is in the application list only, with no range or curve.

## Model

AO is an ideal voltage source of 0.4 V + 4.0 V x ppm / 2000, capped at 4.8 V; DO is 3.3 V when ppm is above 500 and 0 V otherwise. The `ppm` prop is a slider. **The curve is illustrative, not a sheet value**: the sheet gives sensing resistance ratios on a plot and a load-resistor circuit, not a module output voltage. Label `ideal`: fixed levels from a slider. The catalog slider is labelled CO2 equivalent (200 to 2500 ppm); the sheet gives no CO2 curve, so that axis is a convention of the simulator, not a sheet quantity.

## Test cases

- `src/__tests__/gasSoilCards.test.ts` - "the three parts carry VCC and GND; pin order on the board is not on any opened sheet (unverified)".
- `src/__tests__/gasSoilCards.test.ts` - "specs carry the sheet values: soil 0-3.0 V and 3.3-5.5 V, MQ-2 300-10000 ppm and 5 V / 31 ohm heater, MQ-135 5 V / 33 ohm heater".
- `src/__tests__/gasSoilCards.test.ts` - "mq135-air AO at 10, 500, 2000 and 2500 ppm (illustrative curve)".
- `src/__tests__/gasSoilCards.test.ts` - "mq135-air DO is 0 V at 500 ppm and 3.3 V just above it".

## Known limits

- The AO and DO levels and the 500 ppm threshold are illustrative, not derived from the sheet's Rs/Ro curves or from any module's comparator setting.
- Outputs are off outside 3.0 to 5.5 V (an assumed module range; the sheet gives Vc 5 V +-0.2 V for the heater circuit only) and the warning `sensor-unpowered-<id>` is raised.
- The heater (5 V, 33 ohm, up to 800 mW) draws no current, and the preheat time (over 24 hours) is not modelled.
- No temperature or humidity dependence, no response time, no drift.
- Pin order unverified. Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
