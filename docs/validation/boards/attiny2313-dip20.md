# Validation card: ATtiny2313A Bare MCU (DIP-20) (board)

## Part

- Catalog kind: `attiny2313-dip20`
- Part: ATtiny2313A (Atmel, now Microchip), 20-pin PDIP, 2 KB flash, 128 B SRAM, 128 B EEPROM, no ADC.
- Header source: Figure 1-1 "Pinout ATtiny2313A/4313", PDIP/SOIC view, pins 1 to 20.

## Accuracy label

`generic-model`

## Sources

- ATtiny2313A/4313 datasheet doc8246, https://ww1.microchip.com/downloads/en/DeviceDoc/doc8246.pdf, proprietary (footer: "All rights reserved", no open licence; reference only, ledger licence field proprietary-own), opened 2026-11-27 (ledger). Read again for this card: the PDIP pinout with all alternate functions and the front page (18 I/O lines, 2/4 KB flash, 1.8 to 5.5 V, 20 MHz at 4.5 to 5.5 V, USART, USI, no ADC).

## Model

`attiny2313Layout` in `src/catalog/mcuCatalog.ts`: pins 1 to 10 on the left, pins 20 to 11 on the right, as the figure. All 20 pins were compared with the figure again for this card; none differed, so the catalog is unchanged. This chip had earlier been given the ATtiny84 layout; that was corrected before this card (see `attiny2313Pins.test.ts`).
- UART on PD0 and PD1, USI SDA on PB5 and SCL on PB7, MISO on PB6, PWM-typed pins PB2 (OC0A), PB3 (OC1A), PB4 (OC1B), PD5 (OC0B). PA2 is the RESET pin as shipped; PA0 and PA1 are the crystal pins. No pin has an ADC channel.
- The catalog numbers are the port order: PA0 to PA2 = 0 to 2, PB0 to PB7 = 8 to 15, PD0 to PD6 = 16 to 22.

## Test cases

- `src/__tests__/attiny2313Pins.test.ts` (existing): column order and pin numbers, labels, no ADC, roles, 18 I/O pins with port and bit, saved wires that used the old layout, and a digitalWrite and digitalRead run.
- `src/__tests__/attiny2313Card.test.ts` (new): front-page numbers (2 KB, 128 B, 5 V, 20 MHz limit), 20 pins and 18 I/O pins, gpio number rule, roles, and this card with its ledger entry. The pin tests pass on the old code; the card test failed until this card existed.

## Known limits

- UNVERIFIED: the numbers (PA = 0 to 2, PB = 8 to 15, PD = 16 to 22) are a port-order convention; no ATtiny Arduino core was opened.
- A sketch that uses LED_BUILTIN gets a no-on-board-LED notice (bare chip). analogWrite prints a "PWM pin table not modelled" notice; the chip has four PWM outputs (OC0A, OC0B, OC1A, OC1B) and no table is modelled.
- PA2 as an I/O pin needs the RSTDISBL fuse (not modelled). Interrupt, timer-input and comparator functions (INT0, INT1, T0, ICP, AIN0, AIN1, XCK) are not typed; each pin has one type.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
