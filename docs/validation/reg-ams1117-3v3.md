# Validation card: AMS1117-3.3 LDO Regulator

## Part

- Catalog kind: `reg-ams1117-3v3`
- Manufacturer and part number: Advanced Monolithic Systems AMS1117-3.3, SOT-223.
- Package / dimensions source: AMS1117 datasheet page 1, pin connections: SOT-223 top view, 1 ground/adjust, 2 VOUT, 3 VIN (tab is VOUT on the TO-252 drawing).

## Accuracy label

`generic-model`

## Sources

- AMS1117 1 A low dropout voltage regulator datasheet, Advanced Monolithic Systems, http://www.advanced-monolithic.com/pdf/ds1117.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json. Read: page 1 (features, ordering, pin connections) and the electrical characteristics table (output voltage, dropout, current limit, minimum load rows).

## Model

A fixed voltage source on OUT, referenced to the GND pin, solved each iteration as max(0, min(3.3 V, Vin - Vgnd - dropout)), the same stamp as the L7805 (see docs/validation/reg-7805.md). Dropout is 1.1 V. A GND pin with no DC path to ground gives 0 V and the critical fault `regulator-no-ground-<id>`; an input below 3.3 V + 1.1 V raises `regulator-dropout-<id>`.

| Model parameter | Value used | Datasheet |
|---|---|---|
| Output voltage | 3.3 V | 3.3 V typ, 3.251 to 3.349 V at VIN = 4.8 V, IOUT = 0 mA, TJ = 25 C |
| Dropout voltage | 1.1 V | 1.1 V typ, 1.3 V max at IOUT = 0.8 A |

## Test cases

- `src/__tests__/regulatorDropout.test.ts` - "AMS1117-3.3 with 5 V in holds 3.3 V, with 4 V in gives 4 - 1.1 = 2.9 V, with 3 V in gives 1.9 V".
- `src/__tests__/regulatorDropout.test.ts` - "reg-ams1117-3v3 (AMS ds1117 page 1, SOT-223: 1 ground/adjust, 2 VOUT, 3 VIN): pins GND, OUT, IN; set 3.3 V and dropout 1.1 V typ as in the datasheet".
- `src/__tests__/regulatorDropout.test.ts` - "GND pin not wired: no output (0 V) and a critical regulator-no-ground fault, instead of a made-up 5 V" (run on the 7805, the same regulator code path).

## Known limits

- The dropout is the typical value at 0.8 A. Below that load the real dropout is smaller, so the model is conservative. The datasheet maximum is 1.3 V.
- No output tolerance, line or load regulation, current limit (1.1 A typ at VIN - VOUT = 1.5 V) or minimum load current (5 mA typ, 10 mA max), no thermal limit, no output-capacitor stability behaviour.
- The catalog label "VIN (4.5-12V)" and IoutMax 1.0 A were not checked against a datasheet table; the datasheet says "Output Current of 1A" on page 1.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
