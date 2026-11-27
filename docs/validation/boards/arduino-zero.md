# Validation card: Arduino Zero (board)

## Part

- Catalog kind: `arduino-zero`
- Manufacturer and part number: Arduino Zero, ABX00003, ATSAMD21G18 (ARM Cortex-M0+), 48 MHz, 256 KB flash, 32 KB SRAM, plus an AT32UC3A4256 as the on-board EDBG debugger.
- Header source: the Arduino Zero full pinout (ABX00003) for the header order, the port line of every pad and the PWM marks, and ArduinoCore-samd `variants/arduino_zero` for the Arduino pin numbers, the LED, the I2C pads and the SPI pins.

## Accuracy label

`generic-model`

## Sources

- Arduino Zero full pinout ABX00003, https://docs.arduino.cc/resources/pinouts/ABX00003-full-pinout.pdf, CC-BY-SA-4.0 (the last page states "This work is licensed under the Creative Commons Attribution-ShareAlike 4.0 International License"; reference only, nothing copied), opened 2026-11-27 (ledger), read as an image and as text: the digital header order (D21/SCL PA23, D20/SDA PA22, AREF PA03, GND, ~D13 PA17 SCK, ~D12 PA19 CIPO, ~D11 PA16 COPI, ~D10 PA18 SS, ~D9 PA07, ~D8 PA06, D7 PA21, ~D6 PA20, ~D5 PA15, ~D4 PA08, ~D3 PA09, D2 PA14, D1/TX PA10, D0/RX PA11), the power header (IOREF, RESET, +3V3, +5V, GND, GND, VIN), the analog pads (A0 PA02 "A0D14" to A5 PB02 "A5D19"), LED_BUILTIN on PA17, TX LED PA27, RX LED PB03, and the current notes (7 mA per pin, 46 mA max source, 65 mA max sink per pin group).
- ArduinoCore-samd `variants/arduino_zero/variant.h` and `variant.cpp`, https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/variants/arduino_zero/variant.cpp, LGPL-2.1 (file header), idea-reference-only, opened 2026-11-27 (ledger). Read for: NUM_DIGITAL_PINS 20, NUM_ANALOG_INPUTS 6, NUM_ANALOG_OUTPUTS 1, PIN_A0 14 to PIN_A5 19, PIN_DAC0 14 (the A0 pad), PIN_WIRE_SDA 20, PIN_WIRE_SCL 21, PIN_SPI_MISO 22 / MOSI 23 / SCK 24 (the ICSP header, not header pins), LED_BUILTIN 13. Nothing is copied into the repo.
- ArduinoCore-samd `cores/arduino/wiring_analog.c`, https://raw.githubusercontent.com/arduino/ArduinoCore-samd/master/cores/arduino/wiring_analog.c, LGPL-2.1 (file header), idea-reference-only, opened 2026-11-27 (ledger). Read for `static int _readResolution = 10` (10-bit reads by default from a 12-bit ADC) and `if (ulPin < A0) ulPin += A0;` (a number below A0 is the analog channel, so `analogRead(0)` reads A0).
- Microchip SAM D21/DA1 family datasheet DS40001882H, https://ww1.microchip.com/downloads/aemDocuments/documents/MCU32/ProductDocuments/DataSheets/SAM-D21-DA1-Family-Data-Sheet-DS40001882H.pdf, proprietary-own (last page: "© 2018, Microchip Technology Incorporated ... All Rights Reserved"; reference only), opened 2026-11-27 (ledger). Read: Arm Cortex-M0+ at up to 48 MHz, up to 256 KB flash and 32 KB SRAM, one 12-bit 350 ksps ADC, one 10-bit 350 ksps DAC.

## Model

Left column: IOREF, RESET, 3.3V, 5V, GND, GND2, VIN, then A0 to A5. Right column: D21 (SCL), D20 (SDA), AREF, GND3, then D13 down to D0. 31 pins in all. A0 to A5 are Arduino pins 14 to 19 on ADC channels 0 to 5; the A0 pad is also DAC0, so it is one pin labelled `A0/DAC0` rather than a second pad. D20 and D21 are the only I2C pins. SPI is on D13 (SCK), D12 (CIPO), D11 (COPI) and D10 (SS), as the pinout marks them. The 10 PWM pads the pinout marks with a tilde are D3 to D6 and D8 to D13, and D2 and D7 carry none. A catalog pin has one type, so D10 to D13 are typed as the SPI pads they also are and their PWM role is kept in the label. D1/D0 are the Serial1 transmitter and receiver. LED_BUILTIN is D13.

Analog reads follow the SAMD core: `analogRead(0)` reads A0, `analogRead(14)` is A0 as well, reads are 10 bits by default and `analogReadResolution(12)` gives the ADC's full 12 bits. Before this card the Zero was modelled with the Uno's layout and the Uno's electrical claims: A0 to A5 were typed with AVR port and bit numbers, A4 and A5 were typed as the I2C pins (on this board I2C is D20/D21 and A4/A5 are plain analog inputs), the D20/D21 pads, the digital-header ground and the SPI roles of D10 to D13 were missing, and every pin claimed to be 5 V tolerant, which is wrong for a 3.3 V board. Existing pin ids are unchanged, so saved projects keep their wiring; the board is taller than before.

`analogRead` on the Zero needed the simulator's SAM branch: the SAM and SAMD cores both map a number below A0 to the analog channel, and the Zero's A0 is pin 14, so without it `analogRead(0)` would fall through to the generic path, find no pin that is both pin 0 and an ADC channel, and return 0 with a notice.

## Test cases

- `src/__tests__/zeroDatasheet.test.ts`: the power header and A0-A5 in order; the digital header order; A0-A5 on pins 14 to 19 with ADC channels 0 to 5 and the DAC label on A0; D0-D13 and D20/D21 each once with their Arduino number; I2C only on D20/D21 with A4/A5 typed analog; SPI on D13/D12/D11/D10; the 10 PWM pads with D2/D7 plain; 31 pins with unique ids, offsets and numbers; every id the Uno-shaped entry used still present; 3.3 V with no 5 V-tolerant pin and the default set; 48 MHz, 256 KB, 32 KB, LED on D13 reading back what it drives; `analogRead(0)` on A0 at 10 bits and `analogReadResolution(12)` giving 12 bits; the card and ledger URLs. Before the change the header, I2C, SPI, PWM, tolerance and analogRead tests failed.
- The SAM branch is also covered from the Due side in `dueDatasheet.test.ts` (a block that runs the Zero), so dropping the Zero from that branch fails a test rather than passing silently.
- Existing Zero behaviour and the Uno-form-factor tests (`unoDatasheet.test.ts`) run in the gate.

## Known limits

- UNVERIFIED: the ICSP header (CIPO/COPI/SCK on chip pins 22/23/24, with its own RESET and +5V), the EDBG debugger and its virtual COM port, the two USB ports, the TX/RX LEDs, the ATN pad and the barrel-jack power path are not modelled.
- The SAMD21 itself is not emulated; this card covers the board wiring, pin names, ADC channels and the analogRead mapping only. The 10-bit DAC, the SERCOM pin mux and the 12-bit write resolution are not modelled electrically.
- The catalog places the 18 digital-header pads in one column, as the real board does, but the board's second row of headers (the ICSP) is not drawn.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 16 (the core sets it to A2, for reference only), MOSI 23, MISO 22, SCK 24, SDA 20, SCL 21, LED_BUILTIN 13 (variants/arduino_zero/variant.h). Pinned by src/__tests__/coreSketchNames.test.ts.
