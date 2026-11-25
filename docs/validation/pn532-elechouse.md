# Validation card: Elechouse PN532 NFC Module V3

## Part

- Catalog kind: `pn532-elechouse`
- Manufacturer and part number: NXP PN532 on the Elechouse NFC Module V3
- Package / dimensions source: Front 4-pin and side 8-pin headers from the Elechouse V3 manual. On-screen size is a drawing, not to scale.

## Accuracy label

`visual-only`

## Sources

- Elechouse PN532 NFC Module V3 manual, http://www.elechouse.com/elechouse/images/product/PN532_module_V3/PN532_%20Manual_V3.pdf, vendor manual, accessed 2026-11-26. Also in docs/ledgers/sources.json.
- Pin list verified by the Simulation team in docs/notes/module-variants-pinout.md (branch p0/component-audit).

## Model

None. The part has pins and drawings only. It draws no current and answers no bus. Simulation attaches behaviour in a later change.

## Test cases

- src/__tests__/moduleFamilies.test.ts: pin ids in header order (GND VCC SDA SCL SCK MISO MOSI SS VCC2 GND2 IRQ RSTO), registered as visual-only, shows in the picker, real and diagram art draw with every label inside the part, and the diagram uses theme colours.

## Known limits

No electrical behaviour. The side header repeats VCC and GND, so those pins have ids VCC2 and GND2 and the same label. The interface switch (I2C, SPI, HSU) is drawn, not working. Switching from the basic PN532 module keeps wires on GND, VCC, SDA, SCL, SS and IRQ only.

## Status

draft, reviewer: pending, date: 2026-11-26
