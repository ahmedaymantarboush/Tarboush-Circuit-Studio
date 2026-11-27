# Validation card: ATmega328P Bare MCU (DIP-28) (board)

## Part

- Catalog kind: `atmega328p-dip28`
- Part: ATmega328P (Microchip, same die family as ATmega48A/PA/88A/PA/168A/PA/328), 28-pin SPDIP, 32 KB flash, 2 KB SRAM, 1 KB EEPROM.
- Header source: Figure 1-1 "Pinout ATmega48A/PA/88A/PA/168A/PA/328/P", 28 SPDIP view, pins 1 to 28.

## Accuracy label

`generic-model`

## Sources

- ATmega48A/PA/88A/PA/168A/PA/328/P datasheet DS40002061B, https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf, proprietary-own, opened 2026-11-27 (ledger). Read: the 28 SPDIP pinout with every alternate function; the front page (1.8 to 5.5 V, 23 programmable I/O lines, speed grades 0 to 4 MHz at 1.8 to 5.5 V, 0 to 10 MHz at 2.7 to 5.5 V, 0 to 20 MHz at 4.5 to 5.5 V).

## Model

`atmega328DipLayout` in `src/catalog/mcuCatalog.ts`: pins 1 to 14 on the left, pins 28 to 15 on the right, exactly as the figure. The test compared all 28 pins with the figure; no pin differed, so the catalog is unchanged.
- Types follow the figure: RXD and TXD on PD0 and PD1, SCL and SDA on PC5 and PC4, SCK, MISO, MOSI, SS on PB5 to PB2, ADC0 to ADC5 on PC0 to PC5, PWM-typed pins PD3, PD5, PD6 and PB1 (OC2B, OC0B, OC0A, OC1A). PB2 and PB3 also carry OC1B and OC2A but show their SPI role (one type per pin).
- The SPDIP has no ADC6 and ADC7 (they exist only on the 32-pin TQFP and 32-pin VQFN in the Figure 1-1 pinouts, not on the 28-pin VQFN), and the catalog has none.
- PC6 is the RESET pin as shipped (the RSTDISBL fuse can turn it into an I/O pin; that fuse is not modelled).
- The catalog numbers are the Arduino Uno numbers: PD0 to PD7 = 0 to 7, PB0 to PB5 = 8 to 13, PC0 to PC5 = 14 to 19.
- Clock 16 MHz at 5 V is inside the datasheet speed grade (20 MHz at 4.5 to 5.5 V).

## Test cases

- `src/__tests__/atmega328pDipPins.test.ts`: column order and pin numbers, 28 unique pins, port, bit, Arduino number and type of every I/O pin, ADC0 to ADC5 only, supply and ground types, the front-page numbers (32 KB, 2 KB, 5 V, 1.8 to 5.5 V), and this card with its ledger entry. The pin tests pass on the old code too, because the layout was already correct; the card test failed until this card existed.

## Known limits

- UNVERIFIED: the numbers 20 (PB6), 21 (PB7) and 22 (PC6) are this simulator's convention. The Uno has no Arduino number for them and no Arduino core for the bare chip was opened.
- UNVERIFIED: analogWrite on this board prints a "PWM pin table not modelled" notice and treats every pin as PWM. The chip has six PWM outputs (OC0A, OC0B, OC1A, OC1B, OC2A, OC2B); the table for this kind is not added by this card.
- Interrupt and timer-input functions (INT0, INT1, XCK, T0, T1, ICP1, AIN0, AIN1, CLKO) are not typed; each pin has one type. Fuses (RSTDISBL, CKDIV8, clock source) are not modelled.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
