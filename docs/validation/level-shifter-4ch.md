# Validation card: 4-Channel Bidirectional Level Shifter

## Part

- Catalog kind: `level-shifter-4ch`
- Manufacturer and part number: SparkFun-style BSS138 4-channel module (catalog part number BSS138-4CH; topology of SparkFun BOB-12009)
- Package / dimensions source: none. A module symbol with LV, LV1 to LV4, GND, HV, HV1 to HV4, GND.

## Accuracy label

`generic-model`

## Sources

- BSS138 datasheet (Fairchild, hosted by SparkFun), https://cdn.sparkfun.com/datasheets/BreakoutBoards/BSS138.pdf (electrical table read): VGS(th) 0.8 / 1.3 typ / 1.5 V at 1 mA; RDS(on) 1.0 typ and 6.0 ohm max at VGS 4.5 V, 3.5 ohm max at 10 V.
- SparkFun BOB-12009 schematic V13, https://cdn.sparkfun.com/assets/1/b/c/3/c/522637c5757b7fdc5d8b456b.pdf (read as an image): per channel one BSS138, gate to LV, source on the LV pin, drain on the HV pin, 10k from the LV pin to LV and 10k from the HV pin to HV. Licence CC BY-SA 3.0: used as idea reference only, nothing copied (ledger).
- SparkFun hookup guide, https://learn.sparkfun.com/tutorials/bi-directional-logic-level-converter-hookup-guide/all : HV must be higher than LV, both supplies required.
- Both sources are in `docs/ledgers/sources.json`.

## Model

Four Level-1 (Shichman-Hodges) N-channel devices per part in `src/simulation/spiceSolver.ts`, gate on LV, source on LVn, drain on HVn, with symmetric source and drain swap so a low on the HV side turns the channel on from the other end. VGS(th) 1.3 V (typical). RDS(on) is set to the sheet MAXIMUM, 6.0 ohm at VGS 4.5 V, a conservative choice (typical is 1.0 ohm). 10 kohm pull-ups on every LVn to LV and every HVn to HV. The previous model used 3.5 ohm at 4.5 V, which is the 10 V maximum row, and was corrected here.

## Test cases

- `src/__tests__/levelShifterCard.test.ts` - "channel on-resistance at VGS 4.5 V is the sheet maximum, 6.0 ohm (not 3.5 ohm, which is the 10 V figure)".
- `src/__tests__/levelShifterCard.test.ts` - "the HV pull-up is 10 kohm: a 10 kohm load from an idle HV1 to ground gives 2.5 V".
- `src/__tests__/levelShifterCard.test.ts` - "LV1 at 2.25 V (VGS 1.05 V, below the typical threshold): channel off, HV1 stays at 5 V".
- `src/__tests__/levelShifterCard.test.ts` - "LV1 at 1.9 V (VGS 1.4 V, above the typical 1.3 V): channel on, HV1 pulled down near LV1".
- `src/__tests__/levelShifterCard.test.ts` - "LV1 at 1.6 V (VGS 1.7 V, above the 1.5 V maximum threshold): channel on, HV1 pulled down near LV1".
- `src/__tests__/levelShifterCard.test.ts` - "four channels, 10 kohm pull-ups, BSS138 threshold and on-resistance as on the sheet".
- `src/__tests__/golden/circuits.test.ts` - "idle: LV side sits at 3.3 V, HV side at 5 V (10k pull-ups, channel off)".
- `src/__tests__/golden/circuits.test.ts` - "low from the LV side pulls the HV side low (channel on: Vgs = LV > Vth)".
- `src/__tests__/golden/circuits.test.ts` - "low from the HV side pulls the LV side low (reverse conduction through the symmetric channel)".

## Known limits

- Typical threshold only: the sheet spread (0.8 to 1.5 V) is not modelled, and the tests pin it between VGS 1.05 V and 1.4 V.
- No body diode and no subthreshold conduction: reverse conduction is modelled by the symmetric channel instead, so the brief diode-drop step is absent. No switching times or capacitances (Ciss 27 pF, Coss 13 pF not used), so no speed limit for fast buses.
- No check that HV is above LV: a swapped module is solved as wired and raises no notice.
- The catalog previously listed LowSide 1.8 to 3.6 V and HighSide 3.6 to 5.5 V, which no opened page states; they were removed. SparkFun states the board also works with 2.8 V and 1.8 V devices (product page, not used for a number here).
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
