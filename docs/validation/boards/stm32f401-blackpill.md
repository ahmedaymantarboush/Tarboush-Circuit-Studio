# Validation card: WeAct Black Pill F401CC (board)

## Part

- Catalog kind: `stm32f401-blackpill`
- Part: WeAct Studio Black Pill V1.2 with the STM32F401CCU6.
- Header source: Header 1 and Header 2 pin tables (20 pins each) of the STM32-base page.

## Accuracy label

`generic-model`

## Sources

- STM32-base, WeAct Black Pill V1.2 (STM32F401CCU6), https://stm32-base.org/boards/STM32F401CCU6-WeAct-Black-Pill-V1.2.html, proprietary-own, opened 2026-11-27 (ledger). Read: "Header 1 pins" (5V, G, 3.3, B10, B2, B1, B0, A7..A0, R, C15, C14, C13, VB), "Header 2 pins" (B12..B15, A8..A12, A15, B3..B9, 5V, G, 3.3), and "User LED": PC13, Mode Sink. The two WeAct pages have identical header tables (compared 2026-11-27).
- Pin types (I2C, SPI, UART, ADC, PWM) come from the STM32duino PeripheralPins tables listed in the ledger, not from the STM32-base page. The page lists header names only.

## Model

Left header column and right header column follow the two tables in order. Every GPIO has its own gpio number, port and pin (32 pins, unique). The PC13 LED is a sink, so it is active low. 5V tolerance is not set on any pin.

## Test cases

- `src/__tests__/blackpillPins.test.ts` (existing, both Black Pill kinds): header 1 order, header 2 order, 32 unique GPIOs with port and pin, the "Pinout source" statement, PC13 as the LED, the sink (active-low) LED, and the regression guards for the features that were keyed by pin type.

## Known limits

- UNVERIFIED: pin types come from STM32duino tables (GPL-family source, idea reference only), not from a WeAct or ST page opened for this card.
- UNVERIFIED: 5V tolerance per pin (ST datasheet AF table not opened), so none is claimed.
- The STM32-base page lists names only: no electrical values, no USB-C detail beyond the header.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
