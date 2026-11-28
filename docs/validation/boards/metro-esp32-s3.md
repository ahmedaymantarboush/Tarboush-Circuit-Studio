# Validation card: Adafruit Metro ESP32-S3 (board)

## Part

- Catalog kind: `metro-esp32-s3`
- Part: Adafruit Metro ESP32-S3 (product 5500), ESP32-S3 dual Xtensa LX7 at 240 MHz, silkscreen N16R8 (16 MB flash, 8 MB PSRAM), 3.3 V logic, Uno-shaped headers, microSD slot, NeoPixel.
- Header source: the official Adafruit pinout PDF for the pad order and the GPIO behind each pad, plus the arduino-esp32 variant file for the Arduino numbers.

## Accuracy label

`generic-model`

## Sources

- Adafruit Metro ESP32-S3 Pinout.pdf, https://raw.githubusercontent.com/adafruit/Adafruit-Metro-ESP32-S3-PCB/main/Adafruit%20Metro%20ESP32-S3%20Pinout.pdf, CC-BY-SA 3.0 (license.txt in the Adafruit-Metro-ESP32-S3-PCB repository read; reference only), opened 2026-11-28 (ledger): rendered and read.
- arduino-esp32 variants/adafruit_metro_esp32s3/pins_arduino.h, https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/adafruit_metro_esp32s3/pins_arduino.h, LGPL-2.1 (the arduino-esp32 repository licence; reference only), opened 2026-11-28 (ledger).

## Model

- 17 left pads (IOREF, RESET, 3V3, VHIGH, GND, GND2, VIN, A0 to A5, MISO, SCK, MOSI, SD_CS) and 18 right pads (SCL, SDA, AREF, GND3, D13 to D2, D0 as RX, D1 as TX). The ICSP header repeats RESET, GND and VHIGH, so only MISO, SCK and MOSI get pads; SD_CS (GPIO45) is the microSD chip select pad.
- GPIO numbers: A0 14, A1 15, A2 16, A3 17, A4 18, A5 1, D2 to D13 = GPIO2 to GPIO13 (the file has no Dn names, so the digital pin number is the GPIO), D0 41, D1 40, SDA 47, SCL 48, MISO 21, SCK 39, MOSI 42, SD_CS 45.
- The drawing prints AREF as 3.3V, so the AREF pad is typed vcc.
- ADC: catalog convention for the S3, adc = gpio - 1, so A5 and D2 to D10 are ADC1 channels 0 to 9 and A0 to A4, D11 to D13 are ADC2 channels 13 to 17 and 10 to 12 (GPIO11 to GPIO20 are ADC2 channels 0 to 9).
- Sketch names (sketchAliases, from the core file): SDA 47, SCL 48, SS 45 (the SD_CS pad), MOSI 42, MISO 21, SCK 39, TX 40, RX 41, A0 to A4 = 14 to 18, A5 = 1, A6 = 40, A7 = 41, A8 to A19 = 2 to 13, LED_BUILTIN 13. A6 and A7 are GPIO40 and GPIO41, which are not ADC pins on the S3, so analogRead of them is reported as not an analog input.
- No conflict between the PDF and the core on any number.

## Test cases

- `src/__tests__/metroEsp32S3.test.ts`: both columns in order, the GPIO of every pad, the ADC channel rule, pad types, chip facts, the sketch names, analogRead on a pot at A0 (ADC2) and A5 (ADC1), and the ledger and card entries.

## Known limits

- The NeoPixel (GPIO46), the BOOT button (GPIO0), VBAT, the JTAG header, the microSD data lines and the DEBUG UART pads (GPIO43, GPIO44) are not modelled.
- UNVERIFIED: flash and PSRAM sizes are read from the silkscreen N16R8 in the PDF only; the strapping behaviour of GPIO45 (SD_CS) is not checked.
- Windows and macOS are UNVERIFIED.

## Status

draft, reviewer: pending QA, date: 2026-11-28
