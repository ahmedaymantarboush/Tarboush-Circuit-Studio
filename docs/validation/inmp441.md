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
- Startup (datasheet, Startup section, opened 2026-11-27 in the Mouser copy https://www.mouser.com/datasheet/2/400/INMP441-1112508.pdf): zero output for the first 2^18 SCK cycles after power-up (85 ms at SCK = 3.072 MHz). A stereo WS frame is 64 SCK cycles, so the model outputs exact zeros for the first 4096 frames at any sample rate (256 ms at 16 kHz), counted in delivered frames, not wall time. 4096 frames assumes 64 SCK per frame (24 or 32 bit stereo slots); a 16-bit slot format is 32 SCK per frame, so the real part would stay silent for 8192 frames and the model uses 4096 (known limit). 4096 frames is independent of the sample rate, so a rate change mid-startup needs no conversion. The counter stops one past readiness, so it stays bounded. Losing VDD (below the model threshold) restarts it. The host microphone path has the same startup and does not drain the host ring while starting.
- 24-bit data in a 32-bit slot, MSB first, standard I2S (data changes on the BCLK edge after WS).

Tone synthesis for the sim input (props `toneHz`, `soundLevelDbSpl`) and the host-microphone path (`services/hostAudio`) are stimulators, not part behaviour.

## Test cases

- `src/__tests__/i2s.test.ts` — "delivers a 24-bit tone at the datasheet sensitivity (−26 dBFS @ 94 dB SPL)": full ESP32 + I2S driver circuit; measured peak within ±10% of the closed-form 10^(−26/20)·(2^23−1).
- `src/__tests__/i2s.test.ts` — "louder sound → bigger samples; 120 dB SPL is full scale (AOP)": monotonic with SPL; >0.9 FS at the AOP.
- `src/__tests__/i2s.test.ts` — "L/R strapped to VDD puts data in the right slot": left-slot reader gets silence from a right-slot mic.
- `src/__tests__/i2s.test.ts` — "no clock wire or no power → no data" and "model: slot words and mic level state" (right slot tri-stated, level −26 dBFS at 94 dB SPL).
- `src/__tests__/i2sStartup.test.ts` — startup: first 4096 frames zero and frame 4096 is signal, same frame count at 16 and 48 kHz, mono read, bounded counter, rate change mid-startup, restart after VDD loss through the router, host path zero then full level.
- `src/__tests__/pinouts.test.ts` — "INMP441 module: SCK WS SD L/R VDD GND, datasheet pin names".

## Known limits

- No frequency response shaping of the synthetic tone (flat), no phase/group delay (datasheet group delay 17.2/fS is not modelled).
- The -87 dBFS noise floor is added as sample noise (white, not A-weighted: the weighting is not modelled). The datasheet 20 Hz to 20 kHz band and the 60 Hz and 15 kHz -3 dB points are not applied to the synthetic tone; the host path has a 15 kHz low-pass only.
- No PDM mode, no high-pass filter behaviour of the real ASIC. Standby and power-down modes (SCK stopped, CHIPEN) are not modelled; the 2^17 cycle restart from them is not modelled.
- Startup is counted in frames served to the firmware, so a sketch that reads little audio sees silence for as long as the real part would.
- Polar pattern modelled as omnidirectional at all frequencies (datasheet polar plots not modelled).

## Status

released, reviewer: simulation team, date: 2026-11-26
