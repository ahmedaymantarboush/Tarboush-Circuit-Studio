# Validation card: PC817 Optocoupler

## Part

- Catalog kind: `optocoupler-pc817`
- Manufacturer and part number: Sharp PC817X series (catalog part number PC817)
- Package / dimensions source: none. A four-pin symbol: A (1 anode), K (2 cathode), E (3 emitter), C (4 collector).

## Accuracy label

`generic-model`

## Sources

- Sharp PC817X series datasheet (Farnell copy, the catalog link), https://www.farnell.com/datasheets/73758.pdf (pin table and electro-optical table read): VF 1.2 V typ, 1.4 V max at IF 20 mA; IC 2.5 to 30 mA at IF 5 mA, VCE 5 V; CTR 50 to 600 percent at IF 5 mA; VCE(sat) 0.1 V typ, 0.2 V max at IF 20 mA, IC 1 mA; BVCEO 80 V; isolation 5.0 kV rms; note that CTR variation may increase below IF 1 mA.
- The Sharp PC817 sheet used for the relay card, https://global.sharp/products/device/lineup/data/pdf/datasheet/PC817XxNSZ1B_e.pdf, states CTR 50 to 400 percent: a different sheet variant. This card uses the 600 percent figure of the catalog link.
- Both are in `docs/ledgers/sources.json`.

## Model

Input side: a Shockley junction with Vf 1.2 V at IF 20 mA (the sheet condition; the earlier model used 10 mA, which is not a sheet condition and gave 1.232 V at 20 mA). The emission coefficient n 1.8 is an assumption shared with the other diodes. Output side: no base pin; the collector and emitter are a resistance R = max(VCE, 0.3 V) / (CTR x IF), so IC = CTR x IF while the phototransistor is not saturated. CTR defaults to 1 (100 percent, inside the 50 to 600 percent range) and can be set with the `ctr` prop. Output is clamped between 1 ohm and 100 Mohm. With the LED off the collector leakage is zero (sheet ICEO max 100 nA at 50 V).

## Test cases

- `src/__tests__/pc817Card.test.ts` - "Vf is 1.2 V (sheet typ) at IF 20 mA, within 15 mV, and below the 1.4 V sheet maximum".
- `src/__tests__/pc817Card.test.ts` - "at IF about 5 mA the collector current is in the sheet range 2.5 to 30 mA and equals CTR 100 percent x IF".
- `src/__tests__/pc817Card.test.ts` - "LED off: collector leakage only, the collector sits at the 5 V supply".
- `src/__tests__/pc817Card.test.ts` - "known gap: VCE(sat) at IF 20 mA and IC 1 mA is at least the 0.1 V typical".
- `src/__tests__/pc817Card.test.ts` - "pin ids and labels follow the sheet: 1 anode, 2 cathode, 3 emitter, 4 collector".
- `src/__tests__/pc817Card.test.ts` - "isolation 5000 Vrms and CTR 50 to 600 percent as on the PC817X sheet".
- `src/__tests__/optocoupler.test.ts` - "LED on pulls the output low; LED off leaves it pulled high".

## Known limits

- CTR is a constant: no variation with IF, temperature or ageing, and no rank. The sheet notes CTR variation grows below IF 1 mA.
- Known gap, marked `it.fails`: VCE(sat) reaches about 15 mV at IF 20 mA, IC 1 mA, against 0.1 V typ and 0.2 V max on the sheet, because the output is a pure resistance. Fixing it needs an offset in the output stage.
- No switching speed (sheet cut-off 80 kHz), no BVCEO (80 V) or IF maximum check, no isolation barrier modelled beyond having no shared node.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
