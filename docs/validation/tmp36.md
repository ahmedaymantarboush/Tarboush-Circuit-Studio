# Validation card: TMP36 Low-Voltage Temp Sensor

## Part

- Catalog kind: `tmp36`
- Manufacturer and part number: Analog Devices TMP36 (catalog part number TMP36GT9Z, TO-92)
- Package / dimensions source: none. A three-pin module symbol; no package outline is drawn.
- Pins in the catalog: VCC (+VS, pin 1), OUT (VOUT, pin 2), GND (pin 3), the TO-92 bottom view order of the sheet.

## Accuracy label

`ideal`

## Sources

- Analog Devices TMP35/TMP36/TMP37 datasheet Rev. H, https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): TMP36 supply 2.7 to 5.5 V, 10 mV/C, 0.5 V offset (table 4), 750 mV at 25 C, output voltage range 100 to 2000 mV, TO-92 bottom view pins +VS, VOUT, GND.

## Model

OUT is an ideal voltage source of 0.5 V plus 10 mV per degree C times the `temperatureC` prop (slider -40 to 125 C), clamped between 0 V and 2.0 V (the sheet output range is 100 to 2000 mV; the part itself reaches 100 mV at -40 C so the lower clamp is never reached by the slider). The model is `ideal`. Accuracy (+-1 C typ at 25 C), load regulation, shutdown (not on the TO-92) and supply current (50 uA max) are not modelled. OUT is off when VS is outside 2.7 to 5.5 V.

## Test cases

- `src/__tests__/tempSensorCards.test.ts` - "has VCC, OUT, GND in that order down the left side (lm35 and tmp36)".
- `src/__tests__/tempSensorCards.test.ts` - "tmp36 carries the sheet offset, scale and supply".
- `src/__tests__/tempSensorCards.test.ts` - "-40, 0, 25, 100 and 125 C read 100, 500, 750, 1500 and 1750 mV within 2 mV".
- `src/__tests__/tempSensorCards.test.ts` - "the output is capped at the 2000 mV top of the sheet output range".
- `src/__tests__/tempSensorCards.test.ts` - "no fault raised".
- `src/__tests__/tempSensorCards.test.ts` - "an unpowered TMP36 (VS floating) does not drive its output"; `src/__tests__/sensorPower.test.ts` "tmp36: VCC unconnected gives no output", the 2.7 V and 5.5 V limits and "above 5.5 V is out of range: no output at 7 V".

## Known limits

- OUT is driven only while VS to GND is 2.7 to 5.5 V (sheet); outside it OUT floats and the warning `sensor-unpowered-<id>` is raised. The sheet absolute maximum is above 5.5 V, so 7 V is treated as out of range, not as damage.
- Ideal source: the sheet specifies load regulation only for 0 to 50 uA, and the model drives any load.
- No accuracy spread, no nonlinearity, no self-heating, no response time, no shutdown pin (TO-92 has none).
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
