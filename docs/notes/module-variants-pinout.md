# Module variants: verified pin lists + sources (for Frontend Module picker)

Every pin list below was taken from the cited sources, not guessed. Pin order is
the physical header order (pin 1 first) as printed on the board. Simulation team
owns behavior/pins; Frontend owns art. Variants hang off the existing base part
via a `variant` prop (picker in properties); per-variant pins + art id come from
the tables below.

## 1. GY-521 (MPU6050 module) — variant of `mpu6050`

Single 8-pin header, in order: **VCC, GND, SCL, SDA, XDA, XCL, AD0, INT**

| Pin | Function |
|---|---|
| VCC | 3.3–5 V in (on-board LDO to 3.3 V) |
| GND | Ground |
| SCL | I2C clock (4.7 kΩ pull-up on module) |
| SDA | I2C data (4.7 kΩ pull-up on module) |
| XDA | Auxiliary I2C data (external magnetometer); usually open |
| XCL | Auxiliary I2C clock; usually open |
| AD0 | I2C address select: LOW = 0x68, HIGH = 0x69 |
| INT | Interrupt out (data ready) |

Behavior delta vs bare `mpu6050`: same register model (i2c.ts `Mpu6050`), but
supply range becomes 3.3–5 V (LDO), address selectable via AD0 pin state
(0x68/0x69), INT pin available.

Sources:
- https://github.com/RobTillaart/GY521 (pin table, "from left to right")
- https://chirayilscitech.com/pinouts/mpu6050/ (pin order, ratings)
- https://electrosome.com/interfacing-mpu-6050-gy-521-arduino-uno/ (LDO, AD0 semantics)

## 2. ZS-042 (DS3231 RTC module) — variant of `ds3231-rtc`

Main 6-pin header, in order: **32K, SQW, SCL, SDA, VCC, GND**
(many boards also carry a second 4-pin power/I2C group: SCL, SDA, VCC, GND)

| Pin | Function |
|---|---|
| 32K | 32.768 kHz open-drain output (EN32kHz bit, on by default) |
| SQW | INT/SQW open-drain: 1 Hz–8.192 kHz square wave or alarm interrupt (active LOW) |
| SCL | I2C clock (4.7 kΩ pull-up on module) |
| SDA | I2C data (4.7 kΩ pull-up on module) |
| VCC | 2.3–5.5 V |
| GND | Ground |

On-board extras the variant should model:
- AT24C32 EEPROM at 0x57 (A0/A1/A2 solder pads move it 0x50–0x57); the DS3231
  itself is fixed at 0x68. An I2C scan of a ZS-042 shows BOTH 0x68 and 0x57.
- CR2032 holder (non-rechargeable; the charging trickle diode/resistor only
  matters with LIR2032 — worth a UI note, not a circuit model).
- DS3231 chip pinout (for the record, Analog datasheet): 1=32kHz, 2=VCC,
  3=INT/SQW, 4=RST, 5–12=N.C., 13=GND, 14=VBAT, 15=SDA, 16=SCL.

Sources:
- https://chirayilscitech.com/pinouts/ds3231-module/ (header order, 0x68 + EEPROM 0x57)
- https://esp32.co.uk/ds3231-rtc-module-pinout-battery-cr2032-esp32-i2c/ (A0–A2 pads, chip pinout)
- https://zencircuitlab.com/parts/ds3231-rtc-module-zs-042 (pull-ups, SQW/32K open-drain)
- https://www.analog.com/media/en/technical-documentation/data-sheets/DS3231.pdf (chip pin description, EN32kHz default on)

## 3. Elechouse PN532 NFC Module V3 — variant of `pn532-nfc`

Front 4-pin header, in order: **GND, VCC, SDA, SCL**
Side 8-pin header, in order: **SCK, MISO, MOSI, SS, VCC, GND, IRQ, RSTO**
2-position DIP switch (S1) selects the host interface, power-cycle required:

| Mode | Switch 1 | Switch 2 |
|---|---|---|
| HSU (UART) — factory default | OFF | OFF |
| I2C | ON | OFF |
| SPI | OFF | ON |

Pin function details:
- SDA/SCL carry I2C; in HSU mode the same two pins are TXD/RXD (printed on the back).
- I2C address fixed at 0x24 (7-bit).
- VCC 3.3–5 V; on-board level shifter: I2C/UART 3.3–24 V TTL, SPI 3.3 V TTL
  with 100 Ω series resistors.
- IRQ: interrupt out (active low, optional for I2C polling libraries).
- RSTO: reset out.
- PCB antenna, 5–7 cm read distance (module 42.7×40.4 mm).

Behavior delta: same register model (i2c.ts `Pn532`); variant adds the mode
switch prop (default I2C for sim sanity, but factory default is HSU — flag in
UI), 5 V-tolerant supply, IRQ/RSTO pins.

Sources:
- http://www.elechouse.com/elechouse/images/product/PN532_module_V3/PN532_%20Manual_V3.pdf (switch table, headers, levels)
- https://www.tinkered.ai/components/pn532-nfc (pinout table, 0x24, defaults)

## 4. OV2640 camera breakout (standalone) — new part `ov2640-camera`

The breadboard-friendly standalone module (Arducam-style 2×9 0.1" header).
20 pins, in order:

| # | Pin | Dir | Function |
|---|---|---|---|
| 1 | VCC | in | 3.3 V supply (module has on-board LDOs for 2.8 V/1.2 V rails) |
| 2 | GND | — | Ground |
| 3 | SCL | in | SCCB (I2C) clock, 4.7 kΩ pull-up |
| 4 | SDATA | I/O | SCCB data, 4.7 kΩ pull-up |
| 5 | VSYNC | out | Frame valid (active high) |
| 6 | HREF | out | Line valid (active high) |
| 7 | PCLK | out | Pixel clock out |
| 8 | XCLK | in | Master clock in (typ. 24 MHz, 6–27 MHz) |
| 9–16 | DOUT9–DOUT0 | out | Pixel data (8-bit modes use DOUT9–DOUT2; DOUT1/0 only for 10-bit raw) |
| 17 | RST | in | Reset, active LOW |
| 18 | PWDN | in | Power down, active HIGH (tie GND if unused) |

Note: the other common form is the 24-pin 0.5 mm FPC module used on
ESP32-CAM/S3-CAM (mapping already in mcuCatalog CameraSpec; Sunfounder FPC
table and Waveshare schematic cited below for the record). The standalone
part models the 2.54 mm breakout above.

Behavior: SCCB slave (pid 0x26, ver 0x42 at 0x0A/0x0B), virtual frame source
matching the existing CameraSpec simulation; electrical level DOVDD 1.7–3.3 V.

Sources:
- https://www.arducam.com/blog/product/2mp-ov2640-camera-module/ (20-pin table)
- https://files.waveshare.com/upload/9/99/OV2640-Camera-Board-Schematic.pdf (module rails/regulators)
- https://w.electrodragon.com/w/images/1/1b/OV2640_Camera_Module_Hardware_Application_Notes_1.04.pdf (RESETB/PWDN levels, 4.7 kΩ SCCB pull-ups, D9:D2 for 8-bit)
- https://docs.sunfounder.com/projects/esp-cam-kit/en/latest/_sources/component_esp32_extension.rst.txt (24-pin FPC mapping)

## SDK variant mechanics (agreed split)

```ts
// per part (SDK side owns this):
variants: [
  { key: 'module', label: 'GY-521 module', pins: [...], artId: 'gy-521', behaviorProps: { vddMin: 3.3, vddMax: 5 } },
]
```
Frontend renders `artId` and the Module picker; behavior/pins come from the
variant entry. `ds3231-rtc` already carries the ZS-042 header pins on the base
part — moving to a proper variant keeps the bare chip available too.
