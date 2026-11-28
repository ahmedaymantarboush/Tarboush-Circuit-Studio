# Validation card: PN532 NFC Module (Elechouse V3)

## Part

- Catalog kind: `pn532-elechouse`
- Manufacturer and part number: Elechouse PN532 NFC/RFID module V3 (NXP PN532)
- Package / dimensions source: module ~43x27 mm, 4-pin front header + 8-pin side header + 2-bit DIP

## Accuracy label

`generic-model`

## Sources

- Elechouse PN532 Manual V3 (DIP switch table, pinout, level shifter, VCC 3.3-5 V):
  http://www.elechouse.com/elechouse/images/product/PN532_module_V3/PN532_%20Manual_V3.pdf
- See docs/notes/module-variants-pinout.md for the full pin list with sources.
- Pin check (2026-11-26, Elechouse V3 manual text opened): the manual lists the pins VCC, GND, SDA, SCL, SCK, MISO, MOSI, SS, gives VCC 3.3 to 5 V, I2C/UART 3.3 to 24 V TTL, SPI 3.3 V with 100 ohm series resistors, and a two-channel toggle switch that selects HSU, I2C or SPI. The extracted text does NOT give the physical header order, and does not mention RSTO, VCC2 or GND2: the catalog's order (GND VCC SDA SCL front, side header SCK MISO MOSI SS) and the IRQ/RSTO pins are UNVERIFIED against this source.

## Model

DIP switch as the `interfaceMode` prop (variants hsu/i2c/spi, default hsu = factory state).
In I2C mode the register-level PN532 attaches at 0x24 (firmware version register, NTAG215
read/write through the tag provider). In HSU or SPI mode nothing is visible on the I2C bus,
matching the hardware. On-board level shifter is abstracted; supply gate 3.3 V.

## Test cases

- src/__tests__/module-variants.test.ts: default (HSU) module answers NO I2C address;
  with interfaceMode i2c the scanner finds 0x24.

Art and on-screen geometry by Frontend team (p0/art-modules); pin ids match their drawing.

## Known limits

- Supply loss: the model retains its configuration registers when the supply drops and returns (powered() only gates the bus), so the real part's power-on reset is not modelled. Ledger entry `i2c-models-keep-state-across-supply-loss`.
- HSU (UART) and SPI transports are not modeled; IRQ/RSTO lines are pins only.
- RFID field / card presence comes from the tag provider prop, not physics.

## Status

reviewed, reviewer: Circuit simulation team, date: 2026-11-26
