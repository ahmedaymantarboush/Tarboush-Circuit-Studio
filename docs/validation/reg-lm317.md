# Validation card: LM317 Adjustable Regulator

## Part

- Catalog kind: `reg-lm317`
- Manufacturer and part number: Texas Instruments LM317, 3-pin TO-220.
- Package / dimensions source: TI datasheet "LM317 3-Pin Adjustable Regulator" (SLVS044Z, April 2025), section 5 Pin Functions table: ADJUST pin 1, OUTPUT pin 2 (and tab), INPUT pin 3 for the legacy-chip TO-220.

## Accuracy label

`generic-model`

## Sources

- LM317 3-pin adjustable regulator datasheet (SLVS044Z, revised April 2025), Texas Instruments, https://www.ti.com/lit/ds/symlink/lm317.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json. Read: section 5 pin functions and section 6.6 electrical characteristics (reference voltage, adjustment pin current, minimum load current rows).

## Model

OUT is held 1.25 V above ADJ by a floating branch row, so the output follows the divider: VOUT = 1.25 V x (1 + R2/R1) with the ADJ current term left out. The datasheet gives the reference as 1.25 V typ, 1.2 to 1.3 V over 3 V <= VIN - VOUT <= 40 V. When VIN - 3 V is below the target, the output follows VIN - 3 V instead and the warning fault `regulator-dropout-<id>` is raised. The 3 V is the datasheet's lower condition for the reference spec, not a measured dropout.

| Model parameter | Value used | Datasheet |
|---|---|---|
| Reference voltage | 1.25 V | 1.25 V typ, 1.2 to 1.3 V |
| Minimum VIN - VOUT | 3 V | 3 V to 40 V condition for the reference spec |

## Test cases

- `src/__tests__/regulatorDropout.test.ts` - "LM317 follows its ADJ divider: R1 240, R2 720 gives 1.25 x 4 = 5.0 V; R2 2640 gives 15 V".
- `src/__tests__/regulatorDropout.test.ts` - "LM317 with ADJ at ground (R2 tiny) gives the 1.25 V reference and no regulator fault".
- `src/__tests__/regulatorDropout.test.ts` - "LM317 needs about 3 V of headroom (TI: reference holds for VIN - VOUT of 3 V or more): 6 V in for a 5 V setting gives 3 V and a dropout warning".
- `src/__tests__/regulatorDropout.test.ts` - "reg-lm317 has the three TI pin functions ADJUST, INPUT, OUTPUT (TI SLVS044Z pin functions table)".

## Known limits

- The ADJ pin current (50 uA typ, 100 uA max) is not modelled, so VOUT is slightly low for large R2.
- The reference is fixed at 1.25 V: no 1.2 to 1.3 V tolerance, line or load regulation, or temperature drift.
- The minimum load current (3.5 mA typ, 10 mA max) is not enforced: with less load the real output can rise above the setting.
- No current limit, thermal shutdown, ripple rejection or output capacitor behavior. The headroom figure of 3 V is a spec condition, not a measured dropout, and the real dropout depends on load.
- The catalog lists a 1.5 A maximum output current; this card did not verify that figure. The catalog `outputVoltage` prop is no longer used for this part.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
