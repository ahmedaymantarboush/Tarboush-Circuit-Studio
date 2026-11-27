# Validation card: Arduino Due (board)

## Part

- Catalog kind: `arduino-due`
- Manufacturer and part number: Arduino Due, A000062, ATSAM3X8E (ARM Cortex-M3), 84 MHz, 512 KB flash, 96 KB SRAM.
- Header source: the Arduino Due datasheet sections 6.2.1 to 6.2.5 (the 24-pin, 26-pin, SPI and two D22-D53 header tables), the Arduino Due full pinout for the port line of every pad, and ArduinoCore-sam `variant.h`/`variant.cpp` for the Arduino pin numbers, the LED and the default UART, I2C and SPI pins.

## Accuracy label

`generic-model`

## Sources

- Arduino Due datasheet A000062 (revision 2, 20/10/2026), https://docs.arduino.cc/resources/datasheets/A000062-datasheet.pdf, proprietary-own (the PDF carries no licence statement and arduino.cc's terms forbid copying or mirroring platform content, so nothing is reused; reference only), opened 2026-11-27 (ledger). Read: 5.1 specifications (54 digital I/O, 12 analog inputs, 12 PWM, 4 UART, 2 TWI, 2 DAC, 2 CAN, 84 MHz, 512 KB flash, 96 KB SRAM, 3.3 V, "Digital Inputs not 5 V compatible (x54)", VIN 7-12 V with 6-16 V permissible, 8 mA per I/O pin, 130 mA total per I/O lines), 6.2.1 the 24-pin header, 6.2.2 the 26-pin header, 6.2.3 the SPI header, 6.2.4 and 6.2.5 the D22-D53 headers.
- Arduino Due full pinout, https://content.arduino.cc/assets/Pinout-Due_latest.pdf, CC-BY-SA-4.0 (the last page states "This work is licensed under the Creative Commons Attribution-ShareAlike 4.0 International License"; reference only, nothing copied), opened 2026-11-27 (ledger), read as an image and as text: the SAM port line of every pad (D0 PA8, D1 PA9, D2 PB25, D3 PC28, D4 PC26, D5 PC25, D6 PC24, D7 PC23, D8 PC22, D9 PC21, D10 PC29, D11 PD7, D12 PD8, D13 PB27, D14 PD4, D15 PD5, D16 PA13, D17 PA12, D18 PA11, D19 PA10, D20 PB12, D21 PB13, A0 PA16 to A11 PB20, DAC0 PB15, DAC1 PB16, CANRX PA1, CANTX PA0), the two pads at the top of the digital header on PA18/PA17, LED_BUILTIN on PB27, TX LED PA21, RX LED PC30, "ADC channel 15 is not available because connected to the ATSAM3X8E temperature sensor", and the note that CIPO/COPI were previously called MISO/MOSI.
- ArduinoCore-sam `variants/arduino_due_x/variant.h` and `variant.cpp`, https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/variants/arduino_due_x/variant.cpp, LGPL-2.1 (file header), idea-reference-only, opened 2026-11-27 (ledger). Read for the Arduino pin numbers: A0 = 54 to A11 = 65, DAC0 = 66, DAC1 = 67, CANRX = 68, CANTX = 69, SDA1 = 70, SCL1 = 71, LED_BUILTIN = 13, RX LED = 72, TX LED = 73, SDA = 20, SCL = 21, SPI on 74/75/76, Serial = UART0 on D0/D1, Serial1 = D18/D19, Serial2 = D16/D17, Serial3 = D14/D15, and the pin-to-port table for D0 to D53. Nothing is copied into the repo.
- ArduinoCore-sam `cores/arduino/wiring_analog.c`, https://raw.githubusercontent.com/arduino/ArduinoCore-sam/master/cores/arduino/wiring_analog.c, LGPL-2.1 (file header), idea-reference-only, opened 2026-11-27 (ledger). Read for two behaviours the card needs: `if (ulPin < A0) ulPin += A0;` in `analogRead` (a small number is the analog channel, so `analogRead(0)` reads A0) and `static int _readResolution = 10` (10-bit reads by default from a 12-bit ADC).

## Model

Left column: IOREF, RESET, 3.3V, 5V, GND, GND2, VIN (24-pin header pins 2 to 8), A0 to A11, DAC0, DAC1, CANRX, CANTX (pins 9 to 24), then the D22-D52 header (D22, D24 ... D52) and GND4. Right column: SCL1 and SDA1 (the top two pads of the 26-pin header), AREF, GND3, D13 down to D0, D14 to D19, D20, D21, then the D23-D53 header (D23, D25 ... D53) and GND5. The gpio number of every pad is its Arduino pin number (A0 to A11 are 54 to 65, DAC0/DAC1 66/67, CANRX/CANTX 68/69, SDA1/SCL1 70/71), and A0 to A11 carry ADC channels 0 to 11.

D2 to D13 are typed PWM: that is the datasheet's 12 PWM pins, and `variant.cpp` gives each of them a timer or PWM output (TIOA0, TIOA7, TIOB6, TIOA6, PWML7, PWML6, PWML5, PWML4, TIOB7, TIOA8, TIOB8, TIOB0). D0/D1 are Serial (UART0), D18/D19 Serial1 (USART0), D16/D17 Serial2 (USART1), D14/D15 Serial3 (USART3). D20/D21 are the first I2C pair (SDA/SCL, TWI1 on PB12/PB13) and SCL1/SDA1 the second (TWI0 on PA18/PA17). LED_BUILTIN is D13.

Analog reads follow the SAM core: a number below A0 is the channel, so `analogRead(0)` reads A0 and `analogRead(1)` reads A1, and `analogRead(54)` is A0 as well; a digital-only pin gives the "not an analog input" notice and 0. Reads are 10 bits by default and `analogReadResolution(12)` gives the ADC's full 12 bits. Before this card the Due was modelled with the Uno's 20-pin layout: it had A0 to A5 only, no A6 to A11, no DAC, CAN, SDA1/SCL1 or D14 to D53, A0 to A5 were numbered like an AVR (14 to 19) instead of 54 to 59, and `analogRead(0)` returned 0 with a notice because no pin was both pin 0 and an ADC channel.

Three documentation errors were found and are resolved against the pinout's port lines and `variant.h`/`variant.cpp`, not silently:
1. The datasheet's 26-pin table calls the top two pads "D21/SCL1" and "D20/SDA1", and the pinout calls them "D21/SCL" and "D20/SDA". Both show them on PA18/PA17, and the real D20/D21 pads at the bottom of the header are PB12/PB13, so the top pads are SDA1/SCL1 (Arduino pins 70/71) and the D20/D21 part of those labels is wrong.
2. The datasheet's 26-pin table calls pin 18 "D0/TX0"; D0 is the Serial0 receiver in `variant.cpp` (URXD, PA8), so it is modelled as a UART receiver.
3. The pinout labels the DAC pads "DAC2/D66" and "DAC1/D67"; the datasheet (6.2.1 pins 21 and 22) and `variant.h` call them DAC0 (66) and DAC1 (67).
4. The datasheet labels D9 and D8 "SDA2/SCL2", but the SAM core has only two I2C buses (`WIRE_INTERFACES_COUNT 2`: Wire on D20/D21, Wire1 on SDA1/SCL1), so there is no Wire2 and D8/D9 are modelled as the plain PWM pads they are.

The supply table (7-12 V, 6-16 V permissible) and the pinout note ("VIN 6-20 V input") disagree on the top of the range; both are recorded here and the board's note keeps the datasheet figures.

## Test cases

- `src/__tests__/dueDatasheet.test.ts`: the 24-pin header order, A0 to A11 on pins 54 to 65 with ADC channels 0 to 11, DAC0/DAC1/CANRX/CANTX on 66 to 69, the D22-D52 header and its ground; the 26-pin header order (SCL1, SDA1, AREF, GND, D13 down to D0, D14 to D19, D20, D21), the D23-D53 header and its ground; D0 to D53 each with its Arduino number; SDA1/SCL1 typed as the second I2C pair and D20/D21 as the first; the four UART pairs; exactly the 12 PWM pins; 83 pins with unique ids, offsets and numbers; every id the Uno-shaped entry used still present; supply, ground, reference and reset types; 3.3 V with no 5 V-tolerant pin; 84 MHz, 512 KB, 96 KB, LED on D13 and `LED_BUILTIN` reading back what it drives; `analogRead(0)` on A0, `analogRead(54)` on A0, `analogRead(1)` on A1, `analogReadResolution(12)` giving 12 bits, and `analogRead(13)` returning 0; the card and ledger URLs. Before the change the header, analog, DAC, CAN and analogRead tests failed.
- Existing Due behaviour (digital I/O, serial, the Uno-shaped pin ids, `unoDatasheet.test.ts`) runs in the gate.

## Known limits

- UNVERIFIED: the SPI header (CIPO/COPI/SCK on pins 74 to 76, plus its RESET, +5V and GND), the JTAG header, the two USB ports, the RX/TX LEDs, the erase button and the NC pad of the 24-pin header are not modelled. SPI devices cannot be wired to the Due yet: D10 to D13 are not SPI pins on this board, SPI is on that separate header.
- The +5V and GND pads of the D22-D53 headers are the same nets as 5V and GND, so only one ground pin per column is modelled (GND4, GND5) and the header +5V pads are not pins.
- The catalog places D22-D53 in the two columns after the main headers, not in the real board's two separate rows.
- The SAM3X8E itself is not emulated; this card covers the board wiring, pin names, ADC channels and the analogRead mapping only. CAN, the DAC output stage and the 12-bit write resolution are not modelled electrically.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 10 (BOARD_SPI_SS0; the internal PIN_SPI_SS0 is 77), MOSI 75, MISO 74, SCK 76, SDA 20, SCL 21, LED_BUILTIN 13 (variants/arduino_due_x/variant.h). Pinned by src/__tests__/coreSketchNames.test.ts.
