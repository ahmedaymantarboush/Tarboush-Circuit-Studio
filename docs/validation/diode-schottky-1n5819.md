# Validation card: 1N5819 Schottky Diode

## Part

- Catalog kind: `diode-schottky-1n5819`
- Manufacturer and part number: Vishay 1N5819 (sheet covers 1N5817 to 1N5819)
- Package / dimensions source: none. A two-pin symbol (A, K); the sheet's package is DO-204AL (DO-41), not drawn.

## Accuracy label

`generic-model`

## Sources

- Vishay 1N5817 to 1N5819 datasheet, https://www.vishay.com/docs/88525/1n5817.pdf (read as images): 1N5819 VRRM 40 V, IF(AV) 1 A, IFSM 25 A, VF max 0.60 V at 1 A and 0.90 V at 3.1 A, IR max 1 mA at 25 C and 10 mA at 100 C, CJ 110 pF typ. Listed in `docs/ledgers/sources.json`.

## Model

A Shockley junction (shared diode model, n 1.8 assumed) fixed at VF 0.60 V at 1 A (`forwardVoltage` 0.6, `vfCurrentMa` 1000). 0.60 V is the sheet MAXIMUM, not a typical value; the sheet gives no typical table value, only a curve (Fig 3, typical, 25 C) that I read as about 0.19 V at 10 mA and about 0.45 to 0.5 V at 1 A (approximate, read off a log plot). The earlier catalog value of 0.35 V had no table behind it. The model gives 0.65 V at 3.1 A against the 0.90 V maximum (no series resistance).

## Test cases

- `src/__tests__/schottkyCard.test.ts` - "at about 1 A the drop is the sheet maximum VF 0.60 V within 0.03 V".
- `src/__tests__/schottkyCard.test.ts` - "at about 3.1 A the drop stays at or below the sheet maximum VF 0.90 V".
- `src/__tests__/schottkyCard.test.ts` - "at 10 mA it is a low Schottky drop, below the 0.60 V maximum and above 0.3 V".
- `src/__tests__/schottkyCard.test.ts` - "specs: VF 0.60 V max at 1 A (not 0.35 V), IF(AV) 1 A, VRRM 40 V, IFSM 25 A; link is the Vishay 88525 sheet".

## Known limits

- The drop is a worst-case (maximum) curve. At light load (a few mA) the model reads about 0.39 V at 10 mA, higher than the typical curve (about 0.19 V), because the ideality factor 1.8 is shared with silicon diodes and a Schottky is closer to 1.
- No reverse leakage (IR up to 1 mA at 25 C) and no junction capacitance (110 pF), so reverse recovery and rectifier ripple at high frequency are not modelled.
- No current or voltage limit: IF(AV) 1 A, IFSM 25 A and VRRM 40 V are not checked, so an overloaded or reverse-overvolted diode is not flagged.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
