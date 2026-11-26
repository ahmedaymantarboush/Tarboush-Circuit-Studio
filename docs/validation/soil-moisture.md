# Validation card: Capacitive Soil Moisture Sensor

## Part

- Catalog kind: `soil-moisture`
- Manufacturer and part number: DFRobot Gravity SEN0193 capacitive soil moisture sensor (catalog part number SOIL-CAP-V1.2)
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, GND, AOUT. The page opened does not give the pin order on the board, so the order is unverified.

## Accuracy label

`ideal`

## Sources

- DFRobot wiki SEN0193, https://wiki.dfrobot.com/Capacitive_Soil_Moisture_Sensor_SKU_SEN0193 (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): operating voltage 3.3 to 5.5 VDC, output voltage 0 to 3.0 VDC, operating current 5 mA.

## Model

AOUT is an ideal voltage source of 3.0 V - 1.8 V x (moisturePct / 100): 3.0 V dry, 1.2 V in water, 2.19 V at the default 45 percent. **The curve is illustrative**: the page gives only the 0 to 3.0 V output range, not a moisture curve or calibration points. The old catalog spec text '1.2V-2.8V Analog' was not on the page and is replaced.

## Test cases

- `src/__tests__/gasSoilCards.test.ts` - "the three parts carry VCC and GND; pin order on the board is not on any opened sheet (unverified)".
- `src/__tests__/gasSoilCards.test.ts` - "specs carry the sheet values: soil 0-3.0 V and 3.3-5.5 V, MQ-2 300-10000 ppm and 5 V / 31 ohm heater, MQ-135 5 V / 33 ohm heater".
- `src/__tests__/gasSoilCards.test.ts` - "soil moisture 0, 45 and 100 percent read 3.0, 2.19 and 1.2 V".
- `src/__tests__/gasSoilCards.test.ts` - "soil moisture stays inside 0 to 3.0 V for every percent".
- `src/__tests__/gasSoilCards.test.ts` - "drier soil reads a higher voltage".

## Known limits

- The curve is illustrative; a real module needs calibration for its soil (the sheet's example code takes calibration values).
- The 5 mA operating current is not drawn from VCC. AOUT is off outside the sheet 3.3 to 5.5 V and the warning `sensor-unpowered-<id>` is raised.
- No response time, no temperature effect.
- Pin order unverified. Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
