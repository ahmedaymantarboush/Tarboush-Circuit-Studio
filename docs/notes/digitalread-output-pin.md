# digitalRead() of a pin set to OUTPUT, per chip family

Opened 2026-11-28. Behaviour in the simulator: the Arduino `digitalRead()` of a pin the sketch drives (OUTPUT or PWM) reads the solved pad voltage, except on boards whose Arduino core returns the written level (`digitalReadOfOutput: 'latch'` on the board row: Arduino Due and Adafruit nRF52840 Feather, OUTPUT mode only). Tests: `src/__tests__/digitalReadLatch.test.ts` and `src/__tests__/digitalReadBack.test.ts`.

Two questions per family: what the chip register returns for an output-enabled pin (vendor manual), and what the Arduino core's `digitalRead` does (core source). Only the pages and files listed here were opened.

## Verified

- AVR ATmega328P (Microchip ATmega328P datasheet, section 13.2.4 "Reading the Pin Value"): "Independent of the setting of data direction bit DDxn, the port pin can be read through the PINxn register bit." ArduinoCore-avr `wiring_digital.c`: `digitalRead` turns off the pin's PWM timer first, then returns the `portInputRegister` (PINx) bit. Pad read. Models Uno, Nano, Mega-class pin handling as a pad read. The turn-off-PWM step is not modelled.
- STM32F407, F401, F411, F446, L476 (RM0090 section 8.3.4 and the output-configuration list, RM0368, RM0383, RM0390, RM0351; each lists for the output configuration: "A read access to the input data register gets the I/O state" and "A read access to the output data register gets the last written value"): IDR is the pad, ODR is the latch. Pad read.
- ESP32 classic (ESP32 Technical Reference Manual, section 6.2.3): GPIO_IN_REG holds the input value of each pin and the input must be enabled with FUN_IE. arduino-esp32 `esp32-hal-gpio.h` defines `OUTPUT 0x03` (input and output) and `__pinMode` passes `mode & (INPUT | OUTPUT)` to `gpio_config`; `__digitalRead` is `gpio_get_level`. Pad read.
- Arduino Due (ArduinoCore-sam `wiring_digital.c`): `digitalRead` of a pin whose status is digital output returns the written level kept in `g_pinStatus`, not the pin. A pin after `analogWrite` has status PWM and is read from the pin. Latch for OUTPUT. The SAM3X datasheet was not opened.
- Adafruit nRF52 core (`wiring_digital.c`): `digitalRead` returns the OUT bit when the DIR bit is output, else the IN bit; `pinMode(OUTPUT)` also sets the input to disconnected. Latch for OUTPUT. The nRF52840 product specification was not opened (the Nordic download did not answer).

## Read as the input value, not spelled out for an output pin

- RP2040 and RP2350 (datasheets, SIO GPIO_IN "Input value for GPIO pins", RP2350 "Input value for GPIO0...31"; RP2040 GPIO_STATUS has INFROMPAD "input signal from pad, before override is applied"; Pico SDK listing `gpio_get` returns `sio_hw->gpio_in`, arduino-pico `__digitalRead` is `gpio_get`). The sheet does not say in words that an output-enabled pin reads the pad. Modelled as a pad read.
- STM32F103 (RM0008): section 9.1.1 says IDR "captures the data present on the I/O pin at every APB2 clock cycle". Section 9.1.8 (output configuration) says IDR gets the I/O state "in open drain mode" and ODR the last written value "in Push-Pull mode"; it does not say IDR in push-pull. Modelled as a pad read (UNVERIFIED for push-pull).
- Arduino Zero, Feather M0, XIAO SAMD21 (ArduinoCore-samd `wiring_digital.c`): `pinMode(OUTPUT)` sets PINCFG INEN with the comment "to support reading back values", `digitalRead` reads the PORT IN register. Pad read from the core only; the SAMD21 datasheet was not opened.

## UNVERIFIED (nothing opened that states it; modelled as a pad read)

- Other AVR parts (ATmega2560, 32U4, 16A, 32A, ATtiny85, 84, 2313): same port structure assumed, datasheets not opened.
- ESP32-S2, S3, C3, C6, H2, P4 and ESP8266: TRMs not opened. ESP8266 core `__digitalRead` returns the GPIO_IN bit (GPIP).
- STM32duino `digitalRead` goes through `digitalReadFast` and `digital_io_read`; the body of `digital_io_read` was not read.
- SAMD51 (Feather M4, Metro M4), Teensy 4.0 (i.MX RT1062), TM4C123, CH32V003, micro:bit v1 and v2 (non-Arduino runtimes), Raspberry Pi boards: no document opened.
- nRF52 `analogWrite` pins: the core returns OUT while DIR is output, which for a PWM pin is the last digitalWrite level; the model reads the pad (unchanged).
- Windows and macOS are unverified.
