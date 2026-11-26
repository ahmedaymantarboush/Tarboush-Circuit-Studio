# Validation card: 4-Ch Oscilloscope Probe Pod

## Part

- Catalog kind: `oscilloscope-probe`
- Catalog name and part number: 4-Ch Oscilloscope Probe Pod, SCOPE-4CH.
- Pins in the catalog: CH1, CH2, CH3, CH4, GND.

## Accuracy label

`ideal`

## Sources

- No datasheet: this is a simulator instrument, not a purchasable part. The catalog link (Wikipedia) is a concept reference only. The instrument reads the solved node voltage, so its accuracy is the solver's accuracy for the circuit around it; no number in this card comes from a page.

## Model

Once per solver frame the engine records the solved ground-referenced voltage of the nets on CH1 to CH4 into the scope buffer; an unwired channel records 0 V. The pod adds no load. The first pod in the project is the one recorded; without a pod the scope shows the first wired board pins. `ideal`.

## Test cases

- `src/__tests__/probeCards.test.ts` - "oscilloscope-probe" (solver CH1..CH4 voltages, engine scope buffer holds them in order, unwired channel 0).

## Known limits

- The GND pin of the pod is not used: channels are read relative to the circuit ground, not to the pod GND net.
- One sample per frame, no trigger, no bandwidth limit, no probe attenuation. The buffer keeps the last 240 samples.
- An unwired channel records 0 V (the panel cannot tell it from a real 0 V).
- No range limit, no resolution, no noise, no input impedance (a real DMM or scope input is about 10 Mohm).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
