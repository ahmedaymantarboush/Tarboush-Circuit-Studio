# Validation card: ATtiny84 Bare MCU (DIP-14) (board)

## Part

- Catalog kind: `attiny84-dip14`
- Part: ATtiny84 (Atmel, now Microchip), 14-pin PDIP, 8 KB flash, 512 B SRAM, 512 B EEPROM.
- Header source: Figure 1-1 "Pinout ATtiny24/44/84", PDIP/SOIC view, pins 1 to 14.

## Accuracy label

`generic-model`

## Sources

- ATtiny24/44/84 datasheet 8006K, https://ww1.microchip.com/downloads/en/DeviceDoc/doc8006.pdf, proprietary (footer: "All rights reserved", no open licence; reference only, ledger licence field proprietary-own), opened 2026-11-27 (ledger). Read: the PDIP pinout with all alternate functions and the front page (12 I/O lines, 8 single-ended ADC channels, speed grades, 2/4/8 KB flash).

## Model

`attiny84Layout` in `src/catalog/mcuCatalog.ts`: pins 1 to 7 on the left, pins 14 to 8 on the right, as the figure. The test compared all 14 pins with the figure; no pin differed, so the catalog is unchanged and all pin ids stay.
- ADC0 to ADC7 are PA0 to PA7; port B pins have no ADC. USI SDA is on PA6 and SCL on PA4, MISO on PA5, PWM-typed pins are PB2 (OC0A) and PA7 (OC0B). PB3 is the RESET pin as shipped; PB0 and PB1 are the crystal pins.
- The catalog numbers are the port order: PA0 to PA7 = 0 to 7, PB0 to PB3 = 8 to 11.

## Test cases

- `src/__tests__/attiny84Pins.test.ts`: column order and pin numbers, 14 pins, port, bit and number of the 12 I/O pins, the eight ADC channels and no others, pin roles, supply and ground, front-page numbers, and this card with its ledger entry. The pin tests pass on the old code too, because the layout was already correct; the card test failed until this card existed.

## Known limits

- UNVERIFIED: the numbers (PA0 to PA7 = 0 to 7, PB0 to PB3 = 8 to 11) are a port-order convention; no ATtiny Arduino core was opened, and the usual cores number these pins in a different order.
- UNVERIFIED: analogWrite on this board prints a "PWM pin table not modelled" notice. The chip has PWM on PB2 (OC0A), PA7 (OC0B), PA6 (OC1A) and PA5 (OC1B); no table is modelled.
- PB3 as an I/O pin needs the RSTDISBL fuse (not modelled). Differential ADC channels, temperature sensor, pin-change interrupts and the other alternate functions are not modelled; each pin has one type.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
