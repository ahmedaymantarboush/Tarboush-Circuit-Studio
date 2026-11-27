# Validation card: ATmega32A Bare MCU (DIP-40) (board)

## Part

- Catalog kind: `atmega32a-dip40`
- Part: ATmega32A Bare MCU (DIP-40).
- Header source: Figure 1-1 (PDIP) of the datasheet, pins 1 to 40.

## Accuracy label

`generic-model`

## Sources

- ATmega16A datasheet, https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-8154-8-bit-AVR-ATmega16A_Datasheet.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: Figure 1-1 PDIP pinout with alternate functions.
- ATmega32A datasheet, https://www.microchip.com/content/dam/mchp/documents/OTH/ProductDocuments/DataSheets/ATmega32A-DataSheet-Complete-DS40002072A.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: Figure 1-1 PDIP pinout with alternate functions. The two figures list the same pins in the same order.

## Model

`atmega32Dip40Layout` in `src/catalog/mcuCatalog.ts`, shared by the ATmega16A and the ATmega32A: pins 1 to 20 on the left, pins 40 to 21 on the right. Types follow the figure: SS, MOSI, MISO, SCK on PB4 to PB7, RXD and TXD on PD0 and PD1, SCL and SDA on PC0 and PC1, ADC0 to ADC7 on PA0 to PA7, PWM on OC0 (PB3), OC1B (PD4), OC1A (PD5) and OC2 (PD7). The test compares all 40 pins of this board with the figure; no pin differed, so the catalog is unchanged.

## Test cases

- `src/__tests__/avrDip40Pins.test.ts` (84 tests for both kinds): column order and pin numbers, unique ids, port and bit of each of the 32 I/O pins, types, ADC channel numbers, the power and passive pins, and these cards with their ledger entries. The tests pass on the old code too, because the shared layout was already correct.

## Known limits

- UNVERIFIED: JTAG on PC2 to PC5 is a fuse and is not modelled; those pins are plain GPIO.
- Pins with an interrupt or timer-input function (INT0, INT1, INT2, T0, T1, XCK, ICP1, AIN0, AIN1) are not typed; each pin has one type.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
