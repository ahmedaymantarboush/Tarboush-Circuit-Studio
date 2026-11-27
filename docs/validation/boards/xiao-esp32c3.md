# Validation card: Seeed Studio XIAO ESP32-C3 (board)

## Part

- Catalog kind: `xiao-esp32c3`
- Manufacturer and part number: Seeed Studio XIAO ESP32-C3, ESP32-C3-MINI-1 module, 4 MB flash, 400 KB SRAM.
- Header source: Seeed pinout sheet (front) and the wiki pin table.

## Accuracy label

`generic-model`

## Sources

- Seeed Studio XIAO ESP32C3 getting started page, https://wiki.seeedstudio.com/XIAO_ESP32C3_Getting_Started/, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger). Read: the pin table (D0 GPIO2 ADC1_CH2, D1 GPIO3 ADC1_CH3, D2 GPIO4 ADC1_CH4, D3 GPIO5 ADC2_CH0, D4 GPIO6 I2C SDA, D5 GPIO7 I2C SCL, D6 GPIO21 U0TXD, D7 GPIO20 U0RXD, D8 GPIO8, D9 GPIO9, D10 GPIO10 FSPICS0), "GPIO2, GPIO8 and GPIO9 in the chip are Strapping Pins", "A3(GP105) uses ADC2, which may become inoperative due to false sampling signals", "there is no LED_BUILTIN available for the XIAO ESP32C3", 11 GPIO, 4 ADC.
- Seeed Studio XIAO ESP32-C3 pinout sheet (front), https://files.seeedstudio.com/wiki/XIAO_WiFi/XIAO_ESP32-C3_front_pinout.png, CC-BY-SA-4.0 (Seeed wiki licence page, https://wiki.seeedstudio.com/License/; reference only), opened 2026-11-27 (ledger), read as an image: left D0 to D6 = GPIO2 3 4 5 6 7 21; right VBUS, GND, 3.3V-OUT, D10 D9 D8 D7 = GPIO10 9 8 20; D0-D3 marked ADC1/A0, ADC1/A1, ADC1/A2, ADC2/A3; only CHARGE_LED (not a GPIO), BOOT (GPIO9), CHIP_EN (reset) and LNA_IN besides the pads.
- Espressif ESP32-C3 series datasheet v2.5, https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf, proprietary-own (copyright notice, all rights reserved; reference only), opened 2026-11-27 (ledger): GPIO2/3/4/5 = ADC1_CH2/CH3/CH4 and ADC2_CH0; section 2.3.3 lists GPIO2, GPIO8 and GPIO9 as the strapping pins; section 3.1 Table 3-3 says SPI boot needs GPIO9 HIGH and allows any value on GPIO8, joint download boot needs GPIO8 HIGH and GPIO9 LOW, and note 2 says GPIO2 does not actually determine the boot mode, it is only recommended to pull it up because of glitches.

## Model

Pin list in `src/catalog/mcuCatalog.ts` (`xiaoC3Layout`). 14 castellated pads: left D0-D6, right 5V GND 3V3 D10 D9 D8 D7, all with the ids the board already had (`GPIO2` ... `GPIO21`, `5V`, `GND`, `3V3`), so saved wires stay connected. D0-D2 carry ADC1 channels 2, 3 and 4; D3 carries ADC2 channel 0. GPIO9 (the BOOT pad) says "Boot strapping pin: LOW at reset enters download mode", GPIO8 says "Strapping pin: must be HIGH to enter download mode; also controls ROM messages", and GPIO2 says "Strapping pin: does not pick the boot mode, but pull it up (datasheet Table 3-3 note 2)", which is what the datasheet actually says: GPIO2 is not a boot-mode selector. D4/D5 are the I2C pins and D6/D7 the UART0 pins. The board has no user LED.

Before this card the board was credited with a built-in LED on GPIO8, which is the SPI clock pad: `LED_BUILTIN` aliased D8, so a sketch that blinked the "on-board LED" lit an LED wired to D8 instead of nothing. It now has no built-in LED and `LED_BUILTIN` gives the no-on-board-LED notice and prints -1.

ADC2: GPIO5 is ADC2 channel 0, stored as 10 (ADC1 channels keep their number; ESP-IDF GPIO guide for the ESP32-C3, https://docs.espressif.com/projects/esp-idf/en/stable/esp32c3/api-reference/peripherals/gpio.html, Apache-2.0 repo licence, reference only, ledger). ADC2 cannot be read while Wi-Fi is on; UNVERIFIED here: the simulator does not model that limit. A sketch still addresses the pin by its GPIO number.

## Test cases

- `src/__tests__/esp32c3Gpio5Adc.test.ts`: GPIO5 is channel 10 on all three C3 boards, ids unchanged, analogRead(5) reads a pot.
- `src/__tests__/xiaoPins.test.ts`: both pad columns in order, 14 pads and the unchanged ids, the ADC channels (D0-D2 = ADC1 2/3/4, D3 = ADC2 0, stored as 10), no built-in LED, `LED_BUILTIN` driving nothing on D8 and printing -1, the three strapping notes word for word (GPIO9, GPIO8, GPIO2) and no strapping note on any other pad, the ADC2 warning in the board note, an I2C scan finding a DS3231 on D4/D5, Serial on the UART pads, 3V3 and 5V through the solver, and a saved project loading every pad without a note. Before the change the LED and strapping tests failed.

## Known limits

- The simulator does not model ADC2 losing accuracy while Wi-Fi is on; the note on the board states the limitation instead.
- UNVERIFIED: the back-side JTAG pads (GPIO4-GPIO7 as MTMS/MTDI/MTCK/MTDO) and the antenna switch pin are not on the header and are not modelled.
- The ESP32-C3 core itself is emulated by the ESP32 engine, not by this card; this card covers the board wiring and the pin names only.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-27
