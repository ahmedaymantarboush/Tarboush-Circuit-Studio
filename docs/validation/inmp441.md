# Validation card: INMP441 I2S MEMS Microphone Module

## Part

- Catalog kind: `inmp441`
- Manufacturer and part number: TDK InvenSense INMP441 (bottom-port omnidirectional MEMS microphone, I2S digital output), on the common 6-pin breakout module.
- Package / dimensions source: INMP441 datasheet, pinout and package section (pin names SCK, WS, SD, L/R, VDD, GND).

## Accuracy label

`generic-model`

## Sources

- INMP441 datasheet, TDK InvenSense, https://product.tdk.com/system/files/dam/doc/product/sw_piezo/mic/mems-mic/data_sheet/inmp441.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Behavioural I2S microphone model in `src/simulation/devices/i2s.ts` (class `Inmp441`), driven through `I2sRouter.read`. Datasheet parameters (Electrical Characteristics table, p.3):

- Sensitivity −26 dBFS at 94 dB SPL (1 kHz reference): output amplitude = 10^(−26/20) FS at 94 dB SPL, scaled linearly with SPL.
- Acoustic Overload Point 120 dB SPL: output saturates at full scale above the AOP.
- SNR 61 dBA: an idle channel reads the noise floor near −87 dBFS (−26 − 61).
- Supply range 1.8–3.3 V per the datasheet. Note: the model produces clock-synchronised data whenever VDD ≥ 1.6 V - the 1.6 V threshold is a MODEL choice (unpowered reads must return zeros), not a datasheet number; the datasheet minimum operating VDD is 1.8 V.
- L/R pin slot select (p.3, and timing section): L/R=GND (or floating, internal pull-down) places data in the slot where WS is low (left); L/R=VDD places it where WS is high (right). The unselected slot is tri-stated (model returns zeros in that slot, as the bus owner).
- 24-bit data in a 32-bit slot, MSB first, standard I2S (data changes on the BCLK edge after WS).

Tone synthesis for the sim input (props `toneHz`, `soundLevelDbSpl`) and the host-microphone path (`services/hostAudio`) are stimulators, not part behaviour.

## Test cases

- `src/__tests__/i2s.test.ts` — "delivers a 24-bit tone at the datasheet sensitivity (−26 dBFS @ 94 dB SPL)": full ESP32 + I2S driver circuit; measured peak within ±10% of the closed-form 10^(−26/20)·(2^23−1).
- `src/__tests__/i2s.test.ts` — "louder sound → bigger samples; 120 dB SPL is full scale (AOP)": monotonic with SPL; >0.9 FS at the AOP.
- `src/__tests__/i2s.test.ts` — "L/R strapped to VDD puts data in the right slot": left-slot reader gets silence from a right-slot mic.
- `src/__tests__/i2s.test.ts` — "no clock wire or no power → no data" and "model: slot words and mic level state" (right slot tri-stated, level −26 dBFS at 94 dB SPL).
- `src/__tests__/pinouts.test.ts` — "INMP441 module: SCK WS SD L/R VDD GND, datasheet pin names".

## Known limits

- No frequency response shaping (datasheet 20 Hz–20 kHz curve is modelled as flat), no phase/group delay.
- Noise floor is modelled as a level readout, not added sample noise.
- No PDM mode, no high-pass filter behaviour of the real ASIC, no startup delay.
- Polar pattern modelled as omnidirectional at all frequencies (datasheet polar plots not modelled).

## Status

released, reviewer: simulation team, date: 2026-11-26
