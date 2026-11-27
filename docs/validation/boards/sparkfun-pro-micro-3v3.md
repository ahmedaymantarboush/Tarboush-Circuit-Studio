# Validation card: SparkFun Pro Micro 3.3V/8MHz (board)

## Part

- Catalog kind: `sparkfun-pro-micro-3v3`
- Part: SparkFun Pro Micro DEV-12587, ATmega32U4 with native USB, 3.3 V, 8 MHz.
- Header source: the SparkFun datasheet drawing ProMicro8MHzv2.pdf, with the SparkFun Arduino_Boards promicro variant header for the Arduino numbers.

## Accuracy label

`generic-model`

## Sources

- SparkFun Pro Micro DEV-12587 datasheet drawing, https://cdn.sparkfun.com/assets/7/6/c/a/c/ProMicro8MHzv2.pdf, CC-BY-SA-4.0 (CC BY SA logo on the drawing; sparkfun/Pro_Micro LICENSE.md: SparkFun hardware is Creative Commons Share-alike 4.0), idea-reference-only, opened 2026-11-27 (ledger). Rendered and read: left edge TXO RXI GND GND 2 to 9, right edge RAW GND RST VCC A3 A2 A1 A0 15 14 16 10, the port pin of every pad, "RAW: 4V-16V", "VCC: 3.3V at 500mA", RX LED PB0 D17, TX LED PD5 D30. The 5V (DEV-12640) and 3.3V (DEV-12587) drawings have identical pin tables (compared 2026-11-27); they differ in RAW range, VCC and clock.
- SparkFun Arduino_Boards promicro variant, https://raw.githubusercontent.com/sparkfun/Arduino_Boards/master/sparkfun/avr/variants/promicro/pins_arduino.h, LGPL-2.1-or-later (file header), idea-reference-only, opened 2026-11-27 (ledger). Read: SDA 2, SCL 3, MOSI 16, MISO 14, SCK 15, SS 17, A0 to A5 = 18 to 23, A6 to A11 = 24 to 29, LED_BUILTIN 13, the port tables, the timer table (PWM on 3, 5, 6, 9, 10, 11, 13), analog_pin_to_channel.
- The drawing and the core agree on every pad number and port, so there is no conflict to record.

## Model

- New board (before this card the catalog had no Pro Micro). 24 pads: left edge D1 (TXO), D0 (RXI), GND, GND2, D2 to D9; right edge RAW, GND3, RST, VCC, A3, A2, A1, A0, D15, D14, D16, D10. Both edges start on the same row.
- Ports: D0 PD2, D1 PD3, D2 PD1, D3 PD0, D4 PD4, D5 PC6, D6 PD7, D7 PE6, D8 PB4, D9 PB5, D10 PB6, D14 PB3, D15 PB1, D16 PB2, A0 to A3 PF7, PF6, PF5, PF4. Arduino numbers: D0 to D10 as named, D14 MISO, D15 SCK, D16 MOSI, A0 to A3 = 18 to 21.
- Not broken out, so no pad: D11 (PB7), D12 (PD6), D13 (PC7), A4 (PF1), A5 (PF0). The core numbers 22 and 23 for A4 and A5 have no pad.
- Analog: the catalog `adc` value is the Arduino analog index (A0 = 0 ... A3 = 3; D4, D6, D8, D9, D10 are A6, A7, A8, A9, A10 = 6 to 10). Sketch names A0 to A11 are 18 to 29 (A6 = 24 on D4, as in the core). Reads are 10 bits.
- Roles: I2C SDA D2 and SCL D3; UART D0 RX and D1 TX; SPI SCK D15, MISO D14, MOSI D16 (the SPI header numbers); the sketch names SDA, SCL, MOSI, MISO and SCK map to those pads. SS is 17 (the RX LED pin), which has no pad.
- analogWrite follows the timer table: PWM on the pads D3, D5, D6, D9, D10; other pads get a digital level. The drawing says the Arduino IDE renders all PWM as 8-bit.
- RAW is passive: the regulator is not simulated. VCC is 3.3 V. RST is passive. Pads are not 5 V tolerant on this board.
- No built-in LED: the core defines LED_BUILTIN 13, but PC7 is not on the board's pads and the board has only RX and TX LEDs, so `builtInLedGpio` is left unset and a sketch that drives LED_BUILTIN gets the generic "no on-board LED" notice.

## Test cases

- `src/__tests__/sparkfunProMicro.test.ts` (both kinds): both edges in order and 24 pads, the pads the board lacks, supply and ground types, port, bit and number of all 18 I/O pads, analog indices, roles, USB and the missing LED pin, voltage and clock of each board, VCC through the solver (5 V and 3.3 V), analogRead(A0, 18, 0, A6, 24), the sketch names, an I2C scan on D2 and D3, the analogWrite PWM set, direct PORTD and PORTB writes, Serial, and these cards and their ledger entries.
- Mutation checks (each restored afterwards): swapping the MOSI and MISO aliases, removing the PWM table, removing the A0 to A11 constants, dropping the analog index from D4, and making the 3.3V board 5 V tolerant each make a test fail.

## Known limits

- UNVERIFIED: the ATmega32U4 datasheet was not opened for this card (only the drawing and the core header); the USB pins, the RX and TX LEDs, the caterina bootloader and its double-tap reset, the external interrupt table (`digitalPinToInterrupt` 0 to 2, 1 to 3, 2 to 1, 3 to 0, 7 to 4 in the core) and the PORTE and PORTF registers are not modelled.
- Direct port writes land on ports B, C and D only; D7 (PE6) and the analog pads (PF) have no register model, as on the Leonardo.
- The J1 jumper (connects VCC to USB, bypassing the regulator) and the RAW to VCC regulation are not modelled.
- Clone boards with other pad orders are not covered.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
