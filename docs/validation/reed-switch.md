# Validation card: Magnetic Reed Switch Module (KY-025)

## Part

- Catalog kind: `reed-switch`
- Manufacturer and part number: KY-025 reed module (Joy-IT guide; reed capsule, LM393-type comparator, potentiometer, two LEDs).
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: VCC, DO, GND. The real module also has an analog output AO (the guide lists analog out and digital out); AO is not in the catalog. The guide's pinout is an image that could not be read, so the pin order is unverified.

## Accuracy label

`ideal`

## Sources

- Joy-IT KY-025 guide (copy on uelectronics.com), https://uelectronics.com/wp-content/uploads/2017/06/KY-025-Joy-IT.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): the digital out switches when a magnetic field is detected past a potentiometer-set level; the analog out is the amplified signal and is inverted; LED1 shows power, LED2 shows a detected field. It gives no supply range, no polarity of the digital out and no switching distance.
- The old catalog link (a Littelfuse MDR reed switch sheet, dead and for a bare reed capsule, not this module) is replaced by the guide above.

## Model

DO is an ideal voltage source: 0 V while the `triggered` toggle (Magnet Near) is on and 3.3 V while it is off. **The polarity (active low) is unverified**: the guide does not state which level DO takes on detection. `ideal`.

## Test cases

- `src/__tests__/touchReedCards.test.ts` - "reed-switch: DO is 0 V with the magnet near and 3.3 V without (polarity unverified)".
- `src/__tests__/touchReedCards.test.ts` - "reed-switch has no AO pin (the real module has an analog output)".
- `src/__tests__/touchReedCards.test.ts` - "ttp223-touch and reed-switch datasheet links point at opened sources listed in the ledger".

## Known limits

- DO polarity unverified; the levels are fixed at 0 and 3.3 V regardless of supply.
- No analog output AO (inverted per the guide), no potentiometer threshold, no switching distance, no reed contact resistance, bounce or operate/release time.
- The output does not depend on VCC: unpowered, the module still drives DO.
- Pin order unverified. Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
