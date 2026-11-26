# Validation card: MQ-2 Smoke & Combustible Gas

## Part

- Catalog kind: `mq2-gas`
- Manufacturer and part number: Hanwei MQ-2 sensor (catalog part number MQ-2)
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, GND, DO, AO. The module pin order is not on the sensor sheet (it has a 6-pin sensor, not the 4-pin module), so the order is unverified.

## Accuracy label

`ideal`

## Sources

- MQ-2 sheet (copy on pololu.com), https://www.pololu.com/file/0J309/MQ2.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): detection 300-10000 ppm, Vc 5 V, heater 5 V, heater 31 ohm +-3 ohm, 900 mW max, preheat over 48 hours.

## Model

AO is an ideal voltage source of 0.4 V + 4.0 V x ppm / 2000, capped at 4.8 V; DO is 3.3 V when ppm is above 500 and 0 V otherwise. The `ppm` prop is a slider. **The curve is illustrative, not a sheet value**: the sheet gives sensing resistance ratios on a plot and a load-resistor circuit, not a module output voltage. Label `ideal`: fixed levels from a slider.

## Test cases

- `src/__tests__/gasSoilCards.test.ts` - "the three parts carry VCC and GND; pin order on the board is not on any opened sheet (unverified)".
- `src/__tests__/gasSoilCards.test.ts` - "specs carry the sheet values: soil 0-3.0 V and 3.3-5.5 V, MQ-2 300-10000 ppm and 5 V / 31 ohm heater, MQ-135 5 V / 33 ohm heater".
- `src/__tests__/gasSoilCards.test.ts` - "mq2-gas AO at 10, 500, 2000 and 2500 ppm (illustrative curve)".
- `src/__tests__/gasSoilCards.test.ts` - "mq2-gas DO is 0 V at 500 ppm and 3.3 V just above it".

## Known limits

- The AO and DO levels and the 500 ppm threshold are illustrative, not derived from the sheet's Rs/Ro curves or from any module's comparator setting.
- Outputs are off outside 3.0 to 5.5 V (an assumed module range; the sheet gives Vc 5 V +-0.2 V for the heater circuit only) and the warning `sensor-unpowered-<id>` is raised.
- The heater (5 V, 31 ohm, up to 900 mW) draws no current, and the preheat time (over 48 hours) is not modelled.
- No temperature or humidity dependence, no response time, no drift.
- Pin order unverified. Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
