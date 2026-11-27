# Validation card: STM32F4DISCOVERY / STM32F407G-DISC1 (board)

## Part

- Catalog kind: `stm32f407-discovery`
- Part: STM32F4DISCOVERY (STM32F407G-DISC1), STM32F407VGT6 Cortex-M4F in LQFP100, 1 Mbyte flash, 192 Kbyte RAM, 3.3 V.
- Header source: ST UM1472 Table 7 (pin description versus board functions), columns P1 and P2.

## Accuracy label

`generic-model`

## Sources

- ST UM1472 Rev 9, Discovery kit with STM32F407VG MCU, https://www.st.com/resource/en/user_manual/um1472-discovery-kit-for-stm32f407-mcus-stmicroelectronics.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: the feature list (STM32F407VGT6, 1-Mbyte flash, 192-Kbyte RAM, 3 V and 5 V external supply), section 7.5 LEDs (LD3 orange PD13, LD4 green PD12, LD5 red PD14, LD6 blue PD15, LD7 on PA9, LD8 on PD5), section 7.6 B1 USER on PA0, section 7.4 power note (5V and 3V pins are outputs, below 100 mA), USART2 on P1 pins 13 and 14, and Table 7 for every P1 and P2 pin.
- STM32duino variant_DISCO_F407VG.h, https://raw.githubusercontent.com/stm32duino/Arduino_Core_STM32/main/variants/STM32F4xx/F407V(E-G)T_F417V(E-G)T/variant_DISCO_F407VG.h, BSD-3-Clause (file header, ledger corrected from proprietary-own), idea-reference-only. Read for LED_BUILTIN = LED_GREEN = PD12, Wire on PB7 and PB8, SPI on PA5, PA6, PA7, Serial on PA2 and PA3.

## Model

- The board has two 50-pin headers. Left column is P1, right column is P2, each pin labelled `P1-n NAME` or `P2-n NAME` with the pin number from Table 7; every GPIO of the table is one catalog pin (id `PA0` ... `PE15`, `PH0`, `PH1`), `gpio` = port base + pin (A 0, B 16, C 32, D 48, E 64, H 80).
- Power: P1 3 and 4 VDD, P2 3 and 4 5V, P2 5 and 6 3V, P2 22 VDD; ground pins at P1 1, 2, 5, 23, 49, 50 and P2 1, 2, 49, 50.
- LED_BUILTIN is LD4 on PD12; LD3 PD13, LD5 PD14 and LD6 PD15 are labelled plain pins. B1 USER is PA0.
- Types: ADC channels IN0 to IN7 on PA0 to PA7, IN8 and IN9 on PB0 and PB1, IN10 to IN15 on PC0 to PC5; USART2 PA2 (TX) and PA3 (RX); SPI1 PA4 to PA7; I2C1 PB7 (SDA) and PB8 (SCL).
- analogRead starts at 10 bits (STM32duino ADC_RESOLUTION 10, covered by `adcDefaultResolution.test.ts`).
- Before this layout the Discovery used the Blue Pill pins (20 and 20 pins of a different board). A saved project wired to a Blue Pill pin the Discovery lacks (for example PA12) keeps the wire with one load note.

## Test cases

- `src/__tests__/f407DiscoveryPins.test.ts`: both connectors pin by pin from Table 7, one entry per GPIO, gpio numbering, power and ground pins, P1 pin 48 absent, LEDs and button, ADC channel numbers, UART, SPI and I2C types, analogRead on PA0 and PC1, I2C scan on PB7 and PB8, Serial, LED on PD12, analogWrite, HAL writes on GPIOD and GPIOE, saved Blue Pill projects.
- `src/__tests__/f407HalSweep.test.ts`: HAL GPIO write over every port pin.
- `src/__tests__/adcDefaultResolution.test.ts`: the 10-bit default.
- `src/__tests__/f407Card.test.ts`: this card and its ledger entries.

## Known limits

- UNVERIFIED: P1 pin 48 is not listed in Table 7, so it has no pin. LED polarity (active high) is assumed: section 7.5 says only that each LED is connected to its I/O.
- UNVERIFIED: the 168 MHz clock and the F407VG datasheet figures in the catalog (the datasheet was not opened for this card; UM1472 gives flash and RAM only).
- Not modelled: the ST-LINK/V2-A, the MEMS sensor, the audio DAC and microphone, USB OTG (LD7 on PA9, LD8 on PD5), the SWD pins and the CN2 and CN5 connectors.
- Binary firmware runs on the generic Thumb subset, not a Cortex-M4F model.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
