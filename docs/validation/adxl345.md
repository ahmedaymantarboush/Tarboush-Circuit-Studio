# Validation card: ADXL345 3-Axis Accelerometer

## Part

- Catalog kind: `adxl345`
- Catalog name and part number: ADXL345 3-Axis Accelerometer, ADXL345.
- Pins in the catalog: VCC, GND, SCL, SDA. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- Datasheet link recorded in the catalog: https://www.analog.com/media/en/technical-documentation/data-sheets/ADXL345.pdf (proprietary-own, listed in docs/ledgers/sources.json). It was not opened for this card and no figure from it is used.

## Model

The part answers an I2C address probe at 0x53 when SDA and SCL are wired and the supply pin is wired to 5 V (an I2C scanner finds it). Nothing else: no register, measurement, conversion or output exists, so a library that talks to the part gets no data.

## Test cases

- `src/__tests__/labelCards.test.ts` - "adxl345 card: visual-only, pins match the catalog, classifier level is ack-only" and "adxl345: an I2C scanner finds 0x53 with SDA and SCL wired and not with SDA unwired or the supply pin unwired".

## Known limits

- Address probe only. Nothing may be claimed beyond pin names, the symbol and the probe address.
- No registers and no data path: a library that reads the part gets no data.

## Status

draft, reviewer: pending QA, date: 2026-11-26
