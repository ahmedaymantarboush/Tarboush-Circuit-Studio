# Validation card: Ceramic Capacitor

## Part

- Catalog kind: `capacitor-ceramic`
- Manufacturer and part number: generic MLCC (catalog part number CAP-MLCC-100nF). The catalog links an AVX datasheet; this card does not rely on it.
- Package / dimensions source: none. The two pins are a symbol, not a package drawing.

## Accuracy label

`ideal`

## Sources

- No external document. The model is the capacitor equation i = C dv/dt with trapezoidal integration, stated below. No datasheet value is used.

## Model

A trapezoidal companion model in `src/simulation/spiceSolver.ts` (backward Euler on the first step after a breakpoint), with C from the `capacitanceUf` prop in microfarads (default 0.1). The solver sub-steps adaptively on local truncation error. In a DC operating point the capacitor is open. The capacitor is exact and lossless: no ESR, no leakage, no tolerance, no dielectric voltage or temperature dependence, no rated-voltage limit.

## Test cases

- `src/__tests__/golden/circuits.test.ts` - "RC charge, R=10k C=10uF (tau 0.1 s): within 5 percent of 5(1-e^(-t/tau)) at 0.2 s, 0.4 s, 1 s".
- `src/__tests__/solverCore.test.ts` - "RC at coarse frame (tau 10 ms, dt 16 ms) lands within 5% of exact".

## Known limits

- The catalog shows Voltage 50 V and Dielectric X7R. Neither is modelled and neither was verified against a datasheet page for this card. No overvoltage fault is raised.
- No ESR, ESL, leakage or DC-bias capacitance loss. The part is treated as polarity-free.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
