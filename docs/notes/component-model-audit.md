# Component model audit (integration @ e1ce8bb)

Audit of the parts Ahmed listed, plus every catalog part with behavior 'none'.
Fidelity labels describe the deepest simulation model that part reaches today:

- **register-level**: real device emulation on the simulated bus (I2C/I2S registers, GDDRAM, NTAG memory map) in `src/simulation/devices/`.
- **board-def**: full board definition (pins, flash/RAM, strapping notes) in `src/catalog/mcuCatalog.ts`; GPIO behavior comes from the shared MCU runtime.
- **solver-level**: real electrical stamp in the SPICE solver (resistance, switch connectivity).
- **engine-level**: abstract behavior in the simulation engine / MicroPython runtime (no electrical or protocol model).
- **wiring-only**: catalog part with pins and specs; connectivity only, no behavioral model.
- **none**: behavior 'none', no model of any kind.

## Ahmed's parts

| Part | Exists | Fidelity | Module variants | Datasheet limits | Gap |
|---|---|---|---|---|---|
| ESP32-S3 N16R8 | YES `esp32-s3-n16r8` (mcuCatalog:1511) | board-def: LX7 240MHz, 16MB QSPI flash, 8MB octal PSRAM, GPIO35/36/37 marked reserved w/ strapping note | sibling `esp32-s3-cam-n16r8` | WROOM-1 datasheet URL, flash/PSRAM specs in entry | pin map not yet line-checked vs DevKitC-1 pinout |
| ESP32-CAM | YES `esp32-cam` (mcuCatalog:1694) | board-def + CameraSpec: OV2640 pid 0x26/ver 0x42, real AI-Thinker DVP pin map, flash LED GPIO4 | - | ESP32 datasheet URL | camera frames are virtual (by design) |
| OV2640 | PARTIAL | exists only as CameraSpec inside esp32-cam and esp32-s3-cam-n16r8 | - | - | no standalone OV2640 camera module part |
| INMP441 | YES `inmp441` (addedParts) | register-level: i2s.ts `Inmp441` - real I2S slot packing, gain, noise floor; source signal from props sliders | - | full specs + TDK datasheet URL in entry | simulated audio source is by design |
| MAX98357A | YES `max98357a` (addedParts) | register-level: i2s.ts `Max98357a` - SD-pin thresholds 0.16/0.77/1.4 V per datasheet, I2S decode to speaker | - | specs + Maxim datasheet URL | none found |
| PN532 | YES `pn532-nfc` (componentCatalog:1402) | register-level: i2c.ts `Pn532` - command set, NTAG215 memory R/W, supply-gated (min 2.7V) | described "Adafruit PN532 compatible" only | datasheet URL in entry | Elechouse PN532 variant not selectable (different pinout, HSU/SPI/I2C mode jumpers) |
| NTAG215 | YES `ntag215-card` (addedParts) | register-level: `ntag215Memory` - real 540-byte NTAG215 map, UID + NDEF, proximity-fed to Pn532 | - | NXP NTAG213/215/216 datasheet URL | none found |
| MPU6050 | YES `mpu6050` (componentCatalog:1349) | register-level: i2c.ts `Mpu6050` - WHO_AM_I, accel/gyro/temp registers, supply-gated (min 2.375V) | **GY-521 missing** | - | GY-521 module variant (on-board 3.3V LDO -> VCC 3.3-5V, SDA/SCL pull-ups, AD0, XCL/XDA pins) |
| SH1106 OLED | YES `oled-sh1106-i2c` (addedParts) | register-level: i2c.ts `Sh1106` - 132-col GDDRAM, visible window at column 2, page addressing; `Ssd1306` subclass adds 0x20/0x21/0x22 | SSD1306 sibling part | datasheet URL | none found |
| WS2812B | YES `neopixel-single`, `neopixel-strip-8` (componentCatalog:800/821) | engine-level: RGB array set from the MicroPython `neopixel` API per frame; no 800 kHz bit-timing, no supply-current model | single / 8-strip | WS2812B datasheet URL, timing specs in entry | protocol abstracted (likely right for frame speed); no electrical load model |
| microSD | YES `microsd-module` (componentCatalog:1392) | wiring-only: 'spi-device' generic; no SD command set, no SPI device layer, no FAT/vfs emulation found | - | - | real gap: no SD model at all |
| RCD1027 | YES `vibration-motor-rcd1027` (addedParts) | solver-level: stamps real resistive load R=60 ohm (3V/50mA datasheet); interactive on/off | - | rated V/I in specs | none found |
| Reset/push button | YES `pushbutton` (componentCatalog:1132) + `pushbutton-reset` (addedParts) | solver-level connectivity; press/latch props | both NO tact and reset-to-GND | Omron B3F URL, bounce spec | none found |
| DS3231 | YES `ds3231-rtc` (componentCatalog:1390) | register-level: i2c.ts `Ds3231` - BCD RTC from sim wall-clock start, temperature register, supply-gated (min 2.3V) | ZS-042 style header pins on the part (32K/SQW/SCL/SDA/VCC/GND) | ADI datasheet URL | ZS-042 variant is pin-level only (no battery/charge-circuit nuance) |
| Perfboard | YES `perfboard-12x7` (addedParts) | wiring-only by design (connectivity strips) | - | - | none |

## Catalog parts with behavior 'none'

Six in `src/catalog/componentCatalog.ts` (addedParts/mcuCatalog have none):

| Kind | What it is | Verdict |
|---|---|---|
| `crystal-16mhz` | HC-49S 16MHz crystal, two-pin passive | Low priority: crystals only matter with an oscillator circuit; open-circuit is acceptable, but should be labeled |
| `level-shifter-4ch` | BSS138 4-ch bidirectional level shifter | FILLED (p0/bss138): real stamp - 4x level-1 NMOS (G=LV, S=LVx, D=HVx, Vth 1.3 V, Rds(on) 3.5 ohm) + 8x 10k pull-ups; bidirectional, golden-tested both directions |
| `stlink-v2` | SWD programmer | Host tool; 'none' acceptable |
| `voltage-probe` | Live voltage probe | Instrument; values rendered from solver in CircuitCanvas:1479 - 'none' is intentional |
| `multimeter-node` | DMM | Instrument; same UI-level readout - intentional |
| `oscilloscope-probe` | 4-ch scope pod | Instrument; same - intentional |

## Fill plan (Ahmed's order)

1. ESP32-S3 N16R8: cross-check pin map vs DevKitC-1, fix discrepancies.
2. PN532+NTAG215: Elechouse PN532 variant (selectable), keep register model.
3. MPU6050: GY-521 module variant (LDO supply range, pull-ups, AD0, XCL/XDA).
4. DS3231: ZS-042 variant verification.
5. SH1106: verify (looks complete).
6. WS2812B: protocol abstraction confirmed intended (frame speed); supply-current model FILLED (p0/s3-pinmap): datasheet 1 mA quiescent + 20 mA per lit channel, golden-tested.
7. microSD: build a real SD/SPI model or explicitly declare wiring-only.
8. RCD1027: done (no work).
9. Buttons: done (no work).
10. ESP32-CAM / OV2640: standalone OV2640 part.
