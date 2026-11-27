# Validation card: Adafruit Feather RP2040 (board)

## Part

- Catalog kind: `feather-rp2040`
- Manufacturer and part number: Adafruit Feather RP2040, product 4884, RP2040 (dual ARM Cortex-M0+) with 8 MB QSPI flash on the board, in the Feather form.
- Header source: the Adafruit Feather RP2040 pinout diagram from the board's PCB repository for the pad order and the GPIO behind each pad, the Adafruit pinouts guide for what each pad can do, the product page for the board specs, and the arduino-pico variant `adafruit_feather` for the pins a sketch uses.

## Accuracy label

`generic-model`

## Sources

- Adafruit Feather RP2040 pinout diagram, https://raw.githubusercontent.com/adafruit/Adafruit-Feather-RP2040-PCB/main/Adafruit%20Feather%20RP2040%20pinout.pdf, CC-BY-SA, version not stated (the repository README grants a Creative Commons Attribution Share-Alike licence and points at a license.txt that is not in the repository; reference only, nothing copied), opened 2026-11-27 (ledger), read as an image and as text: the left column (RESET, 3.3V, 3.3V, GND, A0 GP26, A1 GP27, A2 GP28, A3 GP29, D24 GP24, D25 GP25, SCK GP18, MOSI GP19, MISO GP20, RX GP1, TX GP0, D4 GP6) and the right column (VBAT, EN, VBUS, D13 GP13, D12 GP12, D11 GP11, D10 GP10, D9 GP9, D6 GP8, D5 GP7, SCL GP3, SDA GP2), which starts four pad rows below the left top, the STEMMA QT pads repeating SCL GP3 / SDA GP2, and the top-edge NEOPIXEL GP16. The GND and VBAT marks above the right header are dots on the JST battery connector, not pads.
- Adafruit Feather RP2040 pinouts guide, https://learn.adafruit.com/adafruit-feather-rp2040-pico/pinouts, proprietary-own (no open grant found on the page, and it is not a PCB repository, so the PCB repository's Creative Commons grant does not reach it; reference only), opened 2026-11-27 (ledger), read as text: each pad's alternate functions (A0 is ADC0, SPI1 SCK, I2C1 SDA and PWM5A; A3 is ADC3, SPI1 CS, I2C0 SCL and PWM6B; the SPI0 pads are SCK GP18, MO GP19 and MI GP20; RX GP1 and TX GP0 are UART0), BOOTSEL on GPIO4, the NeoPixel on GPIO16, the STEMMA QT I2C pads, and the PWM note that the eight slices give sixteen channels, so two pads on the same slice cannot both be PWM outputs.
- Adafruit Feather RP2040 product page, https://www.adafruit.com/product/4884, proprietary-own (no open grant found on the page; reference only), opened 2026-11-27 (ledger): RP2040 dual Cortex-M0+ at 133 MHz, 264 KB SRAM in six banks, 8 MB SPI flash, 3.3 V logic and power, RGB NeoPixel, STEMMA QT connector, BOOTSEL button and the ROM UF2 bootloader.
- arduino-pico variant `adafruit_feather`, https://raw.githubusercontent.com/earlephilhower/arduino-pico/master/variants/adafruit_feather/pins_arduino.h, LGPL-2.1 (repository licence), idea-reference-only, opened 2026-11-27 (ledger): PIN_LED 13, PIN_NEOPIXEL 16, Serial1 TX 0 / RX 1, SPI0 MISO 20 / MOSI 19 / SCK 18 / SS 17, Wire0 SDA 2 / SCL 3, and `__PIN_D4` 6, `__PIN_D5` 7, `__PIN_D6` 8. Nothing is copied into the repo.
- Raspberry Pi RP2040 datasheet, https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf, CC-BY-ND-4.0, reference only, already in the ledger for the Pico cards: the chip's dual Cortex-M0+ at up to 133 MHz, 264 KB SRAM, the four 12-bit ADC inputs on GPIO26-29, the two UART, two SPI and two I2C peripherals, and the eight PWM slices.

## Model

Left column: RESET, 3.3V, 3.3V, GND, A0, A1, A2, A3, D24, D25, SCK, MOSI, MISO, RX, TX, D4. Right column: VBAT, EN, VBUS, D13, D12, D11, D10, D9, D6, D5, SCL, SDA. 28 header pads in all, in the order the pinout diagram prints them, with the right column starting four rows below the left top as the board does.

A pad keeps the name printed on the board, and the GPIO behind it is the number a sketch uses on the arduino-pico core: A0 to A3 are GPIO26 to GPIO29 and ADC channels 0 to 3, D24 and D25 are GPIO24 and GPIO25, SCK is GPIO18, MO GPIO19, MI GPIO20, RX GPIO1, TX GPIO0, D13 GPIO13 (also the red LED), D12 GPIO12, D11 GPIO11, D10 GPIO10, D9 GPIO9, D6 GPIO8, D5 GPIO7, D4 GPIO6, SCL GPIO3 and SDA GPIO2. So the silkscreen name and the GPIO number differ on D4, D5 and D6 (GPIO6, 7, 8) and the pinout diagram is what settles it.

I2C is the STEMMA QT pair SDA GP2 / SCL GP3, the only pair typed I2C in the catalog; the arduino-pico variant also defines Wire1 on D24 (GP24) and D25 (GP25) with `WIRE_HOWMANY` 1, so it is not modelled as a second bus. SPI0 is SCK GP18, MOSI GP19 and MISO GP20; its chip select GP17 is not on a pad, so no pad is typed as a chip select. UART0 is TX GP0 and RX GP1. Every GPIO can be a PWM output (eight slices, sixteen channels) but a catalog pin has one type, so the PWM role stays in the card and in the board note rather than in a pin type. The RGB NeoPixel is GP16 and BOOTSEL is GP4, neither on a pad; neither is modelled, and LED_BUILTIN is the red LED on GP13, which is the pad D13.

Analog reads follow the arduino-pico core: only GPIO26 to GPIO29 are analog inputs, a read returns 10 bits by default and `analogReadResolution(12)` gives the ADC's full 12 bits. The Feather RP2040 is on the simulator's Pico branch for that reason, so `analogRead(A0)` reads GP26 and `analogRead(0)` is not an analog pin and returns 0 with a notice, as the core does.

Judgment calls recorded here:
- The pinout diagram is the source of record for the pad order and the pad count (28). The Adafruit guide describes the pads by function, not by position, so it is used only for what each pad can do. The GND and VBAT marks above the right header are dots on the JST battery connector and are not header pads.
- No pad is typed as a SPI chip select, because SPI0's SS (GP17) is not brought out on this board.
- The 3.3V pad appears twice on the left column, as it does on the board, so the second carries an id with a `_2` suffix.

## Test cases

- `src/__tests__/featherRp2040Datasheet.test.ts`: both columns in pinout order with the right column four rows lower; the GPIO behind every pad; A0-A3 on GPIO26-29 as ADC channels 0-3 with no other analog pad; I2C only on SDA GP2 / SCL GP3, SPI on SCK/MO/MI and UART on TX GP0 / RX GP1; 28 pads with unique ids, offsets and GPIO numbers; the power and control pads; 133 MHz, 8 MB flash, 264 KB SRAM, LED_BUILTIN on GP13 with the NeoPixel on GP16; 3.3 V with no 5 V-tolerant pad; `analogRead(A0)` on GP26 at 10 bits, `analogReadResolution(12)` giving 12 bits, `analogRead(0)` refused, and `round()` behaving like the Pico's (a double, so `Serial.println(round(2.5))` prints 3.00); the card and ledger URLs and licences.
- Mutation-checked: moving the board off the Pico branch makes the analogRead cases fail, changing a pad's GPIO number or its type fails its case, and removing the card or a source fails the card case.
- The Pico, XIAO RP2040 and Badger 2350 entries share the Pico branch and run in the gate.

## Known limits

- UNVERIFIED: the JST LiPo connector and its charger, the STEMMA QT connector as a separate part, the BOOTSEL button, the NeoPixel's data timing and the exact PWM slice conflicts between pads are not modelled.
- The RP2040 is not emulated; this card covers the board wiring, pad names, GPIO numbers, ADC channels and the analogRead mapping only.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27

## Sketch names

The sketch names are the Arduino pin numbers from the board's own core variant file: SS 17, MOSI 19, MISO 20, SCK 18, SDA 2, SCL 3, LED_BUILTIN 13 (arduino-pico variants/adafruit_feather/pins_arduino.h and generic/common.h). Pinned by src/__tests__/coreSketchNames.test.ts.
