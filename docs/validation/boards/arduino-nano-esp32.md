# Validation card: Arduino Nano ESP32 (ABX00083) (board)

## Part

- Catalog kind: `arduino-nano-esp32`
- Manufacturer and part number: Arduino Nano ESP32 (ABX00083), u-blox NORA-W106-10B module (ESP32-S3), 16 MB external flash, 8 MB PSRAM.
- Header source: Arduino datasheet ABX00083, tables 12.1 (analog, JP1) and 12.2 (digital, JP2).

## Accuracy label

`generic-model`

## Sources

- Arduino Nano ESP32 datasheet ABX00083, https://docs.arduino.cc/resources/datasheets/ABX00083-datasheet.pdf, proprietary-own (the document carries no licence grant; referenced not copied), opened 2026-11-27 (ledger). Read: table 12.1 JP1 (1 D13/SCK, 2 +3V3, 3 BOOT0, 4-11 A0-A7, 12 VBUS, 13 BOOT1, 14 GND, 15 VIN) and table 12.2 JP2 (1 D12/CIPO, 2 D11/COPI, 3 D10/CS, 4-11 D9-D2, 12 GND, 13 RST, 14 D0/RX, 15 D1/TX), section 11.4 "There is no 5V pin available on the Nano ESP32", section 6.4 8 MB PSRAM, section 9 16 MB flash GD25B128EWIGR, component list (DL1 RGB LED, DL2 SCK LED, DL3 power LED).
- arduino-esp32 variant `arduino_nano_nora` pins_arduino.h, https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/arduino_nano_nora/pins_arduino.h, LGPL-2.1 (the arduino-esp32 repository licence, https://github.com/espressif/arduino-esp32), read as an idea reference only, no code copied, opened 2026-11-27 (ledger): D0 44, D1 43, D2 5, D3 6, D4 7, D5 8, D6 9, D7 10, D8 17, D9 18, D10 21, D11 38, D12 47, D13 48, A0 1, A1 2, A2 3, A3 4, A4 11, A5 12, A6 13, A7 14, LED_BUILTIN D13, LED_RED 46, LED_GREEN 0, LED_BLUE 45.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`nanoEsp32Layout`). 30 pins in two 15-pin rows with the Arduino name in `arduinoName` and the GPIO in the pin id (`GPIO48`, ...), so a sketch can use D13 or 48 and the solver sees one pin. A0-A7 are ADC channels 0-7 on GPIO1-4 and GPIO11-14, A4/A5 are I2C SDA/SCL, D10-D13 are SPI CS/MOSI/MISO/SCK, D0/D1 are UART RX/TX, and there is no 5 V pin: VBUS is the only 5 V source (datasheet 11.4).

This card was missing, so the board was documented as `visual-only` even though its pins were already modelled. The audit re-verified every pin against the datasheet tables and the variant and found no pin wrong; what it adds is the record, the 8 MB PSRAM and 16 MB flash figures, and the note that the green channel of the RGB LED is GPIO0, which is also the ESP32-S3 boot strapping pin.

## Test cases

- `src/__tests__/nanoEsp32Pins.test.ts`: both header rows in order (JP1, JP2), every Arduino name on its GPIO with the id `GPIO<n>`, A0-A7 as ADC channels 0-7, SDA/SCL on A4/A5, SPI on D10-D13, UART on D0/D1, no 5V or EN pin, LED_BUILTIN = D13 = GPIO48, sketch constants, analogRead on A0/A3/A6, an I2C scan on A4/A5, a jumper from D13 to D12 reading HIGH, and the load notes for saved projects wired to C3-era ids.
- `src/__tests__/nanoEsp32Pins.test.ts` (card block): the card exists with the `generic-model` label, its two sources are in the ledger with the right licences, and the board note records the PSRAM, the flash part and the GPIO0 green channel.

## Known limits

- The RGB LED (GPIO46 red, GPIO0 green, GPIO45 blue) is not on a header and is not modelled; GPIO0 is also the boot strapping pin, so nothing in the simulator pulls it low at reset.
- UNVERIFIED: what BOOT0 and BOOT1 connect to. The datasheet calls them "Board Reset 0/1"; they are modelled as unconnected labels.
- The ESP32-S3 core itself is emulated by the ESP32 engine, not by this card.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 21, MOSI 38, MISO 47, SCK 48, SDA 11, SCL 12, LED_BUILTIN 48 (variants/arduino_nano_nora/pins_arduino.h, ESP32-style GPIO numbering, the default; with the Arduino-style remap option these would be D10 to D13 and A4 and A5). Pinned by src/__tests__/coreSketchNames.test.ts.
