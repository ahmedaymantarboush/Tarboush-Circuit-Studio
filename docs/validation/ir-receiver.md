# Validation card: VS1838B 38kHz IR Receiver + Remote

## Part

- Catalog kind: `ir-receiver`
- Catalog name and part number: VS1838B 38kHz IR Receiver + Remote, VS1838B.
- Pins in the catalog: SIG, GND, VCC. The ids are the catalog's; see the pin test below for what was checked against a sheet.

## Accuracy label

`visual-only`

## Sources

- VS1838B infrared receiver datasheet, https://uelectronics.com/wp-content/uploads/2017/06/VS1838B-Infrared-Receiver.pdf, vendor-supplied, opened 2026-11-26 (listed in docs/ledgers/sources.json). Read: supply 2.7 to 5.5 V, carrier 38 kHz, ICC 0.8 mA typ, VOL 0.2/0.4 V, VOH 4.5 V. Its pin drawing is not in the extracted text.
- NetSonic page, https://netsonic.fi/en/vs1838b-ir-remote-control-infrared-receiver-datasheet-and-pinout/, opened 2026-11-26: pin 1 OUT, 2 GND, 3 VCC; the same page contradicts itself later, so the pin order is UNVERIFIED.
- The earlier catalog link (components101) is dead and was replaced.

## Model

Symbol and pins only. The remote-button property is a label; nothing generates an IR signal, decodes NEC or drives the OUT pin.

## Test cases

- `src/__tests__/labelCards.test.ts` - "ir-receiver card: visual-only, pins match the catalog, classifier level is visual".
- `src/__tests__/pinouts.test.ts` - "ir-receiver catalog pins are OUT (id SIG), GND, VCC in the NetSonic order" (order UNVERIFIED against a datasheet drawing).

## Known limits

- No NEC decoding and no OUT signal; known-gaps `ir-receiver-no-model`.
- Pin order OUT, GND, VCC comes from one third-party page that contradicts itself; treat as UNVERIFIED.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
