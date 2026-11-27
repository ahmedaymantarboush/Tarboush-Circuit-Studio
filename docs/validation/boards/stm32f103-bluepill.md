# Validation card: STM32F103C8T6 Blue Pill (board)

## Part

- Catalog kind: `stm32f103-bluepill`
- Part: Blue Pill board with the STM32F103C8T6 (LQFP48, 64 KiB flash, 20 KiB SRAM).
- Header source: Header 1 and Header 2 pin tables (20 pins each) of the STM32-base page.

## Accuracy label

`generic-model`

## Sources

- STM32-base Blue Pill, https://stm32-base.org/boards/STM32F103C8T6-Blue-Pill.html, proprietary-own, opened 2026-11-27 (ledger). Read: Header 1 pins (VB, C13, C14, C15, A0..A7, B0, B1, B10, B11, R, 3.3, G, G), Header 2 pins (3.3, G, 5V, B9..B3, A15, A12..A8, B15..B12), User LED: PC13, Mode Sink. The page lists names only.
- ST STM32F103x8 and xB datasheet DS5319 Rev 20, https://www.st.com/resource/en/datasheet/stm32f103c8.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: Table 5 (LQFP48 column), I/O level (FT = 5 V tolerant) and default and remap alternate functions, ADC12_IN channels.

## Model

Header 1 and 2 follow the STM32-base tables in order. Every GPIO has its own gpio number, port and pin (32 pins). The PC13 LED is a sink, so it is active low. 5 V tolerance is set on exactly the header pins Table 5 marks FT. Pin types follow the default functions in Table 5, with I2C1 on PB6/PB7 and the remap on PB8/PB9. ADC index 0 to 9 is PA0 to PA7, PB0, PB1 (ADC12_IN0 to IN9).

## Test cases

- `src/__tests__/bluepillPins.test.ts` (existing): header 1 and 2 order, PB12 port and pin, the PC13 sink LED and the active-low lit logic.
- `src/__tests__/bluepillDatasheet.test.ts`: FT set against Table 5 (18 FT, 14 not FT), 32 unique GPIOs with port and pin, the LED gpio is PC13, USART1/2/3, SPI1/SPI2, I2C1 and remap, ADC 0 to 9 on the right pins only, PWM pins, and the card and ledger sources.

## Known limits

- Fix with this card: PB12 was not marked 5 V tolerant, Table 5 marks it FT. Now it is.
- UNVERIFIED: the page does not say which side of a physical board each header is on, and the catalog places header 1 left and header 2 right.
- UNVERIFIED: PA11 and PA12 are typed gpio. Table 5 lists USB and CAN functions for them; the USB pins are not modelled here.
- UNVERIFIED: the page says "Part: Unknown", so clone boards with other regulators or LED wiring are not covered.
- Not modelled: SWD header (PA13, PA14), BOOT0 and BOOT1 jumpers (PB2), the 8 MHz and 32.768 kHz crystals.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
