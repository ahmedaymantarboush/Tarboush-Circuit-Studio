# Validation card: SH1106 OLED 1.3" 128x64 (I2C)

## Part

- Catalog kind: `oled-sh1106-i2c`
- Manufacturer and part number: Sino Wealth SH1106 OLED controller on the common 4-pin 1.3" I2C module (128x64 monochrome).
- Package / dimensions source: module silkscreen GND VCC SCL SDA; controller die per the SH1106 datasheet.

## Accuracy label

`generic-model`

## Sources

- SH1106 datasheet, Sino Wealth (Pololu mirror), https://www.pololu.com/file/0J1813/SH1106.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.
- Pin check (2026-11-26, SH1106 sheet text opened): the sheet confirms the I2C interface and two 7-bit slave addresses 0111100 and 0111101 (0x3C and 0x3D) chosen by the SA0 pad. It is a controller sheet, so the module header order GND VCC SCL SDA is NOT on it and is UNVERIFIED (it is the common order on 4-pin 1.3 inch modules, not checked against a vendor page). The catalog fixes the address at 0x3C.

## Model

Register-level I2C display controller in `src/simulation/devices/i2c.ts` (class `Sh1106`), driven by the firmware's Wire writes through the I2C bus factory. Datasheet behaviour:

- 132x64 GDDRAM, page addressing only (no horizontal/vertical mode): column and page pointers set by command, data bytes auto-advance the column pointer within the page.
- Module assumption (not from the controller datasheet): the visible 128 columns start at RAM column 2, so writes to columns 0-1 land in hidden RAM and never appear; the model's frame() drops them.
- I2C slave address 0x3C (0x3D when SA0 is pulled high); control byte selects command (0x00) vs data (0x40) streams.
- Commands modelled: set page (0xB0-0xB7), set column low/high nibbles, segment remap (0xA1), COM scan direction (0xC8), display on/off (0xAF/0xAE), inverse display (0xA7), normal display (0xA6).
- Supply: the controller datasheet specifies VDD1 1.65–3.5 V and VDD2 (charge pump) 3.0–4.2 V. The "3.3–5 V module" figure is a module assumption (onboard regulator). The 2.5 V attach threshold is a repo MIN_VDD constant shared with the SSD1306, not a datasheet number.

## Test cases

- `src/__tests__/i2c.test.ts` — "SH1106: page addressing, 2-column offset, no auto page advance": closed-form pixel checks of page fills, the hidden 2-column margin, and inverse display.
- `src/__tests__/i2c.test.ts` — Adafruit_SH110X library end-to-end: `display.begin(0x3C, true)` through Wire into the controller; serial confirms "display ready"; unpowered/unwired cases report the library's allocation failure.
- `src/__tests__/pinouts.test.ts` — "oled-sh1106-i2c: GND VCC SCL SDA at 0x3C, 2-column RAM offset".

## Known limits

- Supply loss: the model retains its configuration registers when the supply drops and returns (powered() only gates the bus), so the real part's power-on reset is not modelled. Ledger entry `i2c-models-keep-state-across-supply-loss`.
- No charge-pump model (contrast/brightness uniform), no scrolling commands, no charge-pump vs external VCC distinction.
- Frame timing is per-transaction, not the panel's real refresh; no I2C clock-stretch or NACK timing.
- Partial-panel variants (SH1107, 64x128) not covered.

## Status

released, reviewer: simulation team, date: 2026-11-26
