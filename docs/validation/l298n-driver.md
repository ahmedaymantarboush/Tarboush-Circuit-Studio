# Validation card: L298N Dual H-Bridge Motor Driver module

## Part

- Catalog kind: `l298n-driver`
- Manufacturer and part number: STMicroelectronics L298 dual full-bridge driver (catalog shows the common L298N module). Only the chip datasheet was read. The module board's own parts (clamp diodes, 5 V regulator, jumpers) were not checked.
- Package / dimensions source: none. Pin names follow the catalog module (ENA, IN1..IN4, ENB, GND, V12, V5, OUT1..OUT4).

## Accuracy label

`generic-model`

## Sources

- L298 datasheet DS0218 Rev 5, STMicroelectronics, https://www.st.com/resource/en/datasheet/l298.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json. Read as page images: page 3 (Table 1, DC output current 2 A), page 5 (Table 4: VS minimum VIH + 2.5 V, VIL max 1.5 V, VIH min 2.3 V, VCEsat source 1.35 V typ at 1 A, sink 1.2 V typ at 1 A), page 8 (Table 5 truth table).

## Model

Four half bridges (`bridgeList` in `src/simulation/spiceSolver.ts`). OUT1 follows IN1 and OUT2 follows IN2 while ENA is high; OUT3 and OUT4 follow IN3 and IN4 with ENB. While the channel is enabled and V12 minus GND is at least 4.8 V, an output with its input high is joined to V12 through 1.35 ohm, and with its input low to GND through 1.2 ohm. These are the 1 A typical saturation drops written as resistances. Enable low, or V12 below 4.8 V, leaves the outputs floating. Inputs count as high above 1.9 V, the midpoint of the datasheet's 1.5 V and 2.3 V limits (a choice, not a datasheet value). Table 5 follows: IN high and low drives the motor one way, low and high the other, equal inputs give no voltage across the load, enable low is free running.
A leg carrying more than 2 A raises the warning `l298-overcurrent-<id>`.

## Test cases

- `src/__tests__/l298n.test.ts` - "forward (IN1 high, IN2 low, EN high): 12 V into 10 ohm gives I = 12/(1.35+10+1.2) = 0.956 A, OUT1 = 12 - 1.35 I, OUT2 = 1.2 I".
- `src/__tests__/l298n.test.ts` - "reverse (IN1 low, IN2 high): the polarity across the load flips".
- `src/__tests__/l298n.test.ts` - "fast stop (IN1 = IN2): no voltage across the load".
- `src/__tests__/l298n.test.ts` - "enable low: outputs float (free running stop), the load sees nothing even with IN1 high".
- `src/__tests__/l298n.test.ts` - "supply below the 4.8 V minimum (VIH + 2.5 V): outputs stay off".
- `src/__tests__/l298n.test.ts` - "a leg above the 2 A DC rating warns; 0.96 A does not".

## Known limits

- The drops are the 1 A typical values as constant resistances. At 2 A the datasheet typical is 2 V source and 1.7 V sink; the model gives 2.7 V and 2.4 V there, and at low current it gives a smaller drop than the sheet's 1 A figure.
- The source leg conducts both ways (a resistor), so motor kick-back into V12 is not blocked. No transient model: a motor switched off gives no spike and the module's flyback diodes were not checked.
- No sense pins, no thermal shutdown, no switching delays, no onboard 5 V regulator behavior (the V5 pin is ignored).
- The 4.8 V minimum is VIH + 2.5 V with VIH read at its 2.3 V minimum.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
