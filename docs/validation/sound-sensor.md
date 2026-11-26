# Validation card: KY-037 Microphone Sound Sensor

## Part

- Catalog kind: `sound-sensor`
- Manufacturer and part number: KY-037 module (Joy-IT guide; electret microphone and LM393 comparator).
- Package / dimensions source: none. A module symbol; no outline is drawn.
- Pins in the catalog: AO, GND, VCC, DO. The pinout in the Joy-IT guide is an image that could not be read, so the order is unverified.

## Accuracy label

`ideal`

## Sources

- Joy-IT KY-037 guide (copy on kamami.pl), https://download.kamami.pl/p587610-KY-037.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): digital out switches when a potentiometer-set extreme value is passed; analog out is the amplified microphone signal; the guide says **the analog signal is inverted** (a loud sound gives a low voltage). It gives no supply range, no dB scale and no numbers. The old catalog link (handsontec) was dead and is replaced by this one.

## Model

AO is an ideal source of 0.2 V + 3.0 V x (dB - 20) / 90 (0.2 to 3.2 V) from the `soundDb` slider, and DO is 3.3 V at 80 dB or more. **The scale, the 80 dB threshold and the DO polarity are illustrative and unverified.** **The model's AO rises with loudness, while the Joy-IT guide says the real signal is inverted**, so a sketch written against the real module's direction reads the opposite way here. Outputs are on only while VCC to GND is 3.0 to 5.5 V (assumed range; vendor pages say 3.3 to 5 V, not opened as sources). `ideal`.

## Test cases

- `src/__tests__/sensorPower.test.ts` - "sound: AO = 0.2 V + 3.0 V x (dB - 20) / 90 (0.2 to 3.2 V); DO high at 80 dB and above".
- `src/__tests__/sensorPower.test.ts` - "each of the three has no output with VCC unconnected".
- `src/__tests__/sensorPower.test.ts` - "rain-sensor and sound-sensor pins: pin order matches the opened page for rain, KY-037 order unverified".

## Known limits

- All levels, the dB scale and the threshold are illustrative.
- AO direction is opposite to the guide (see Model). Not fixed here because the guide gives no gain or offset.
- No waveform: AO is a DC level, so no audio signal, frequency or peak detection.
- The potentiometer sensitivity is not modelled. No supply current.
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
