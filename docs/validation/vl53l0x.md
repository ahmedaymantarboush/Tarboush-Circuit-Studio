# Validation card: VL53L0X Laser ToF Distance (I2C)

## Part

- Catalog kind: `vl53l0x`
- Catalog name and part number: VL53L0X Laser ToF Distance (I2C), VL53L0X.
- Pins in the catalog: VCC, GND, SCL, SDA. The ids are the catalog's; this card does not check them against a datasheet pin table.

## Accuracy label

`visual-only`

## Sources

- Datasheet link recorded in the catalog: https://www.st.com/resource/en/datasheet/vl53l0x.pdf (proprietary-own, listed in docs/ledgers/sources.json). It was not opened for this card and no figure from it is used.

## Model

The part answers an I2C address probe at 0x29 when SDA and SCL are wired and the supply pin is wired to 5 V (an I2C scanner finds it). Nothing else: no register, measurement, conversion or output exists, so a library that talks to the part gets no data.

## Test cases

- `src/__tests__/labelCards.test.ts` - "vl53l0x card: visual-only, pins match the catalog, classifier level is ack-only" and "vl53l0x: an I2C scanner finds 0x29 with SDA and SCL wired and not with SDA unwired or the supply pin unwired".

## Known limits

- Address probe only. Nothing may be claimed beyond pin names, the symbol and the probe address.
- No registers and no data path: a library that reads the part gets no data.

## Status

draft, reviewer: pending QA, date: 2026-11-26
