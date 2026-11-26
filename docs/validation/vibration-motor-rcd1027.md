# Validation card: Coin Vibration Motor RCD1027 (10 x 2.7 mm)

## Part

- Catalog kind: `vibration-motor-rcd1027`
- Manufacturer and part number: RCD1027 flat 10 mm ERM (eccentric rotating mass) coin vibration motor.
- Package / dimensions source: 10 mm diameter x 2.7 mm body, two flying leads (red +, blue -, per the vendor listing).

## Accuracy label

`generic-model`

## Sources

- RCD1027 vendor specification page, https://makerselectronics.com/product/mini-coin-vibration-motor-rcd1027-1-53-7v/, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.
- Pin check (2026-11-26, vendor page opened): the page gives operating voltage 1.5 to 3.7 V, rated 3 V, rated current 50 mA, 11000 +-2500 rpm, 10 mm x 2.7 mm, and "Wire Connection: Red (Positive Pole), Blue (Negative Pole)". The catalog said black for negative; corrected to blue. This is a shop listing, not a manufacturer sheet, so the lead colours are vendor-listed, not manufacturer-verified.

## Model

Electrical load + operating-point model in `src/simulation/spiceSolver.ts` (behavior `vibration-motor`). Vendor parameters:

- Rated 3 V, operating range 1.5-3.7 V: below 1.5 V the motor does not run (state vibrating=false, rpm 0); above 3.7 V the sim raises an over-voltage warning advising a series resistor or the 3.3 V rail.
- Rated current ~50 mA at rated voltage: stamped as a resistive load R = ratedVoltage / ratedCurrent (60 ohm at defaults), so drive circuits (transistor, series resistor) see the real current draw; a reversed connection (>0.5 V) raises an info fault.
- Speed ~11000 rpm at rated voltage (vendor 11000 +/- 2500): modelled rpm scales linearly with terminal voltage up to the 3.7 V clamp.

## Test cases

- `src/__tests__/demoSamples.test.ts` — the Motion-Triggered Vibration Alert sample drives the motor through a 2N2222 + 1N4007 flyback circuit and loads green.
- `src/__tests__/pinouts.test.ts` — "vibration-motor-rcd1027: two leads, red + / blue -, datasheet ratings".

## Known limits

- Resistive load only: no back-EMF, commutation noise, start-up stall current spike, or mechanical spin-up lag.
- Vibration amplitude/grit vs voltage is not modelled (rpm only); no acoustic output.
- Linear rpm-vs-voltage is the vendor curve's first-order shape; the datasheet tolerance band (+/- 2500 rpm) is not rendered.

## Status

released, reviewer: simulation team, date: 2026-11-26
