# Validation card: Active 5V Buzzer

## Part

- Catalog kind: `buzzer-active`
- Manufacturer and part number: generic 12 mm active buzzer sold by net4web (article 0711906114370); catalog part number BUZZER-ACT-5V. No manufacturer name is on the sheet.
- Package / dimensions source: none. A two-pin symbol (+, -); the sheet's 12 mm by 9.5 mm body is not drawn. The longer leg is plus.

## Accuracy label

`generic-model`

## Sources

- net4web active buzzer 5 V datasheet (rev 2023/05/19), https://www.net4web.de/downloads/datasheets/datasheet_active_buzzer_5v_english_190523.pdf (both pages opened, text extracted): optimum 5 V, operating range about 3 to 7 V, current max 30 mA, resonance 2300 Hz +-500, 79 dB at 5 V and more than 85 dB at 7 V. Listed in `docs/ledgers/sources.json`.
- The old catalog link (components101 buzzer page) describes a different part: its PDF is a 6 V buzzer (Farnell ABI-009-RC, rated 6 V, 4 to 8 V, 30 mA max, 2300 +-300 Hz). The catalog said 2400 Hz and 3.3 to 5 V, which neither sheet gives.

## Model

A 180 ohm load (`loadOhm`, an ASSUMPTION: the sheet gives only a 30 mA maximum with no test voltage, and 180 ohm gives 27.8 mA at 5 V, under that maximum). It counts V / 180 ohm in the total supply current (the old model added a flat 12 mA). It reads as sounding (`active`) above 3 V (`minVoltage`, the sheet's lower operating limit, written "about 3 V"). A warning appears above 7 V (`maxVoltage`, the upper end of the operating range); the sheet gives no absolute maximum, and the text says so. The model has no oscillator: the 2300 Hz tone is a label only.

## Test cases

- `src/__tests__/activeBuzzerCard.test.ts` - "at 5 V it sounds, draws about 27.8 mA (180 ohm assumption, under the 30 mA max) and that current is in the total, not a flat 12 mA".
- `src/__tests__/activeBuzzerCard.test.ts` - "the operating range starts at about 3 V: 2.9 V is silent, 3.1 V sounds".
- `src/__tests__/activeBuzzerCard.test.ts` - "below 3 V it is silent but the 180 ohm load still draws: 2.9 V reports about 16 mA in the total".
- `src/__tests__/activeBuzzerCard.test.ts` - "the stamped load is 180 ohm: 5 V through 180 ohm puts 2.5 V across the buzzer".
- `src/__tests__/activeBuzzerCard.test.ts` - "above the 7 V upper operating voltage a warning names 7 V; at 5 V and 7 V there is none".
- `src/__tests__/activeBuzzerCard.test.ts` - "the passive piezo is untouched by this change: it still reads active at 2 V".
- `src/__tests__/activeBuzzerCard.test.ts` - "specs and link: net4web 5 V buzzer sheet, 2300 Hz +-500, 3 to 7 V, 30 mA max, 79 dB at 5 V; no 2400 Hz or 3.3 V".

## Known limits

- The 180 ohm load is an assumption. A real buzzer's current is not an ohmic function of voltage and the sheet does not give a curve; it can read 28 mA at 5 V but 39 mA at 7 V here, above the sheet's 30 mA.
- The sound on and off threshold is the sheet's "about 3 V", a real part may start slightly below or above it. No tone, loudness or frequency spread is simulated.
- This card covers `buzzer-active` only. The passive piezo has its own card, `buzzer-passive.md`.
- The sheet is not consistent about the sound range: its prose says about 4 to 7 V, its table says about 3 to 7 V. This card follows the table (3 V on, 7 V warning).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
