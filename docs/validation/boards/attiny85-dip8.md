# Validation card: ATtiny85 Bare MCU (DIP-8) (board)

## Part

- Catalog kind: `attiny85-dip8`
- Part: ATtiny85 (Microchip), 8-pin PDIP, 8 KB flash, 512 B SRAM, 512 B EEPROM.
- Header source: Figure 1-1 "Pinout ATtiny25/45/85", PDIP/SOIC view, pins 1 to 8.

## Accuracy label

`generic-model`

## Sources

- ATtiny25/45/85 datasheet 2586Q, https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf, proprietary (footer: "All rights reserved", no open licence; reference only, ledger licence field proprietary-own), opened 2026-11-27 (ledger). Read: the PDIP pinout with all alternate functions, the front page (6 I/O lines, 4 single-ended ADC channels, 2.7 to 5.5 V, 20 MHz at 4.5 to 5.5 V).

## Model

`attiny85Layout` in `src/catalog/mcuCatalog.ts`: pins 1 to 4 on the left, pins 8 to 5 on the right, as the figure. One pin was wrong and is fixed:
- PB5 (pin 1, RESET) had no ADC channel. The datasheet lists it as ADC0. It now has ADC channel 0, so `analogRead(A0)` and `analogRead(0)` read it (before, analogRead(A0) printed a notice "not an analog input" and returned 0). Its label is now `1 PB5/RST/A0`. The pin id `PB5` is unchanged, so saved wires still load.
- Unchanged and checked: ADC1 on PB2, ADC2 on PB4, ADC3 on PB3; USI SDA on PB0 and SCL on PB2; PWM on PB1; port and bit of all six I/O pins; VCC and GND.
- The catalog numbers are the port bit (PB0 to PB5 = 0 to 5).

## Test cases

- `src/__tests__/attiny85Pins.test.ts`: column order and pin numbers, 8 pins, port, bit and number of the six I/O pins, the four ADC channels and no others, pin roles, front-page numbers, analogRead of a pot wired to PB5, PB2, PB4 and PB3, and this card with its ledger entry. The PB5 tests failed on the old code (red first) and pass now.

## Known limits

- UNVERIFIED: the numbering PB0 to PB5 = 0 to 5 follows the usual ATtiny Arduino cores; no core was opened.
- UNVERIFIED: analogWrite on this board prints a "PWM pin table not modelled" notice. The chip has PWM on PB0 (OC0A), PB1 (OC0B and OC1A), PB4 (OC1B) and PB3 (inverted OC1B); no table is modelled.
- PB5 is the RESET pin as shipped; using it as an ADC or I/O pin needs the RSTDISBL fuse, which is not modelled (the pin works as ADC0 in the simulator without it). The differential ADC channels, temperature sensor and the other alternate functions are not modelled; each pin has one type.
- The catalog clock is 8 MHz (the internal oscillator speed); the CKDIV8 fuse is not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
