# Validation card: ESP32 DevKit V1 (board)

## Part

- Catalog kind: `esp32-devkit-v1`
- Part: DOIT ESP32 DevKit V1, 30 pins, ESP-WROOM-32 module.
- Header source: no DOIT vendor pin document was found. The two header columns come from third-party pinout pages that agree with each other.

## Accuracy label

`generic-model`

## Sources

- ChipTron ESP32 DevKit V1 pinout, https://chiptron.eu/pinouts/esp32-devkit-v1-pinout/, third-party-unlicensed, idea-reference-only, opened 2026-11-27 (ledger). Read: the 30-pin table (pins 1 to 30), input-only GPIOs, strapping notes, ADC2 and Wi-Fi.
- CircuitState DOIT ESP32 DevKit V1 pinout, https://www.circuitstate.com/pinouts/doit-esp32-devkit-v1-wifi-development-board-pinout-diagram-and-reference/, third-party-unlicensed, idea-reference-only, opened 2026-11-27 (ledger). Read: the page text, the strapping pin table and the PDF drawing label list (same two columns). The page says boards from different vendors vary.
- Espressif ESP32 series datasheet, https://documentation.espressif.com/esp32_datasheet_en.html, proprietary-own, opened 2026-11-27 (ledger entry added with this card). Read: pin overview (GPIO25 ADC2_CH8 and DAC_1, GPIO26 ADC2_CH9 and DAC_2, GPIO27 ADC2_CH7), six input-only GPIOs, five strapping GPIOs.

## Model

Left header, top to bottom: EN, VP (GPIO36), VN (GPIO39), GPIO34, 35, 32, 33, 25, 26, 27, 14, 12, 13, GND, VIN. Right header, top to bottom: GPIO23, 22, 1 (TX0), 3 (RX0), 21, 19, 18, 5, 17 (TX2), 16 (RX2), 4, 2, 15, GND, 3V3. That is ChipTron pins 16 to 30 and pins 15 down to 1. GPIO34, 35, 36 and 39 are input only. SPI is VSPI (23, 19, 18, 5), I2C is 21 and 22, UART0 is 1 and 3. The catalog already matched these pages; this card adds the test that pins it.

ADC map (ESP-IDF GPIO guide for the ESP32, https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger): ADC1 is GPIO36 to 39 (channels 0 to 3) and GPIO32 to 35 (channels 4 to 7); ADC2 is GPIO4, 0, 2, 15, 13, 12, 14, 27, 25, 26 (channels 0 to 9). The catalog `adc` value is the channel for ADC1 and ADC2 channel n is stored as 10 plus n (GPIO4 is 10, GPIO26 is 19), as on the S2, S3 and C3. A sketch still addresses the pin by its GPIO number. ADC2 cannot be read while Wi-Fi is on (ESP-IDF ADC guidance); UNVERIFIED here: the simulator does not model that limit. Before this the ADC2 pins had no channel, so analogRead on them returned 0 with a notice. Pin ids and types are unchanged.

## Test cases

- `src/__tests__/esp32DevkitV1.test.ts`: pin count, both header orders, unique ids, offsets and gpio numbers, supply and ground types, input-only set, SPI, I2C and UART types, ADC types, strapping notes, LED, 5 V tolerance, this card and its ledger URLs.

## Known limits

- UNVERIFIED against a vendor document: DOIT's own pin sheet was not found, so the physical layout rests on two third-party pages that agree.
- UNVERIFIED: ChipTron says the Arduino 3.x default Serial2 pins are GPIO4 and 25, while the DOIT silkscreen RX2 and TX2 are GPIO16 and 17. The catalog keeps the silkscreen assignment.
- Some vendors sell variants with a different pin count or order; only the 30-pin layout is modelled.
- GPIO25 and 26 are typed as plain gpio; their DAC function is not a separate pin type.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
