# Validation card: 5V 2-Channel Relay Module

## Part

- Catalog kind: `relay-2ch`
- Manufacturer and part number: two SRD-05VDC-SL-C relays on a generic module (catalog part number RELAY-2CH).
- Package / dimensions source: none; a module symbol. Pins: VCC, IN1, IN2, GND, COM1, NO1, COM2, NO2 (no NC pins).

## Accuracy label

`generic-model`

## Sources

- Songle SRD-05VDC-SL-C datasheet, https://www.circuitbasics.com/wp-content/uploads/2015/11/SRD-05VDC-SL-C-Datasheet.pdf (coil chart read): 05 V coil, 71.4 mA, 70 ohm +/-10 percent, pull-in 75 percent max, drop-out 10 percent min, operate 10 ms max, release 5 ms max, contact resistance 100 mohm max, 10 A contacts.
- Handson Technology 4-channel relay module guide, https://www.handsontec.com/dataspecs/4Ch-relay.pdf (pages 1 and 2, the schematic read as an image): low-level trigger board, VCC to R1 (1000 ohm) to the optocoupler LED to an indicator LED to IN, phototransistor to a driver transistor, coil on JD-VCC with a flyback diode. R2 and the indicator LED colour are not printed.
- Sharp PC817 datasheet, https://global.sharp/products/device/lineup/data/pdf/datasheet/PC817XxNSZ1B_e.pdf: VF 1.2 V typ at 20 mA, IC 2.5 to 30 mA at IF 5 mA, note that CTR variation may increase below 1 mA.
- All three are listed in `docs/ledgers/sources.json`.

## Model

Two trigger modes selected by the `activeLow` prop. Default (high trigger): the coil is on when a board pin on IN drives high and VCC is wired and not on ground; contact COM to NO (and NC when energised is false, relay-1ch only). A high-trigger board input stage has no source read, so for IN on a net with no board pin the model does not follow it and raises the `relay-in-no-mcu` warning.
Active low (the common blue opto board): a board pin that is an OUTPUT on IN keeps the digital drive rule inverted (low is on, high is off; the pin voltage is the drive, so no second solve). A board pin that drives nothing, alone on the net, gives off; with another element on the net the solved voltage decides. A PWM or DAC pin follows the solved voltage. IN on anything else (a source, a battery, a switch, a transistor, a board supply pin) follows the SOLVED IN voltage through the input stage: IF = (VCC - V_IN - 1.2 V - 2.0 V) / 1 kohm, on the guide's 1 kohm R1 and the PC817 sheet's 1.2 V. The solver finds V_IN with a first DC solve on throwaway state, then sets the coil and solves again.
ASSUMPTIONS (not from a source): (1) the indicator LED drops 2.0 V; (2) the coil is on at 1 mA or more of input current, anchored on the PC817 note about IF below 1 mA, because no source gives the on-current. The guide says each channel needs 15 to 20 mA of driver current, which does not match its own 1 kohm resistor (about 1.8 mA at 5 V), so that figure is not used. A `relay-in-threshold-<id>` warning is raised for 0.1 mA to under 1.5 mA, stating both assumptions. The contact is an ideal short, with no contact resistance (sheet: 100 mohm max), no operate or release time and no bounce.

## Test cases

- `src/__tests__/relay.test.ts` - "relay-1ch: IN high closes COM to NO (5 V across the 1k load), IN low leaves NO floating at 0 V".
- `src/__tests__/relay.test.ts` - "relay-2ch: each channel follows its own input".
- `src/__tests__/relay.test.ts` - "activeLow inverts both channels: IN low closes the contact".
- `src/__tests__/relay.test.ts` - "relay-1ch and relay-2ch: nothing on VCC means the coil is not energized even with the input high".
- `src/__tests__/relay.test.ts` - "IN on a board signal pin keeps the digital rule: low closes, high opens, and no threshold notice is raised".
- `src/__tests__/relay.test.ts` - "IN on the board 5V pin follows the solved voltage: off".
- `src/__tests__/relay.test.ts` - "IN on the board GND pin follows the solved voltage: on".
- `src/__tests__/relay.test.ts` - "active-low with nothing on VCC is off with no probe notice".
- `src/__tests__/relay.test.ts` - "a board signal pin left as INPUT, never configured, or INPUT_PULLUP gives off: the optocoupler LED has no current path".
- `src/__tests__/relay.test.ts` - "relay-2ch active-low: a driven-low channel is on while the unconfigured channel beside it is off".
- `src/__tests__/relay.test.ts` - "a PWM pin on IN follows the solved voltage: a 2.5 V average is off, a 0.4 V average is on".
- `src/__tests__/relay.test.ts` - "the default high-trigger mode on an unconfigured pin stays off".
- `src/__tests__/relay.test.ts` - "IN on a board pin that is INPUT and also wired straight to GND (a closed switch or jumper) is on: the solved voltage is 0 V".
- `src/__tests__/relay.test.ts` - "IN on a board pin that is INPUT and wired to GND through a 1 kohm resistor is on (IF about 1.8 mA)".
- `src/__tests__/relay.test.ts` - "IN on a board pin that is INPUT and also wired to the board 5V pin is off: the solved voltage is 5 V, the digital rule alone would say on".
- `src/__tests__/relay.test.ts` - "IN on an INPUT board pin and a PWM pin shorted together keeps the output rule off: D7 undriven, D9 at 2.5 V average is off".
- `src/__tests__/relay.test.ts` - "IN on a driven-low output pin and a shorted PWM pin takes the digital output rule: on".
- `src/__tests__/relayInput.test.ts` - "IN at 0 V (1.8 mA): coil on, contact closed, no threshold notice".
- `src/__tests__/relayInput.test.ts` - "IN at 5 V (supply): coil off, contact open".
- `src/__tests__/relayInput.test.ts` - "IN at 0.2 V (1.6 mA): on and quiet".
- `src/__tests__/relayInput.test.ts` - "IN at 0.5 V (1.3 mA): on, with the near-threshold notice".
- `src/__tests__/relayInput.test.ts` - "IN at 0.7 V (1.1 mA): on, with the notice".
- `src/__tests__/relayInput.test.ts` - "IN at 0.9 V (0.9 mA): off, with the notice".
- `src/__tests__/relayInput.test.ts` - "IN at 1.6 V (0.2 mA): off, with the notice; at 1.8 V (0 mA): off, quiet".
- `src/__tests__/relayInput.test.ts` - "a 3.3 V logic high on IN with a 5 V VCC keeps it off (a negative input current)".
- `src/__tests__/relayInput.test.ts` - "VCC at 3.3 V and IN at 0 V gives about 0.1 mA: off, with the notice (Handsontec: 3.3 V use is unreliable)".
- `src/__tests__/relayInput.test.ts` - "the notice text states the 1 mA and 2.0 V assumptions, the 1 kohm resistor and that a real board may differ, severity warning".
- `src/__tests__/relayInput.test.ts` - "the default (high-trigger) mode is untouched: IN on a 5 V source gives the old no-MCU warning and no threshold notice".
- `src/__tests__/relayInput.test.ts` - "active-low mode with IN on a non-board net no longer raises the no-MCU warning (the solved voltage is followed)".
- `src/__tests__/relayInput.test.ts` - "relay-2ch active-low: each channel follows its own solved IN".
- `src/__tests__/relayInput.test.ts` - "edges: exactly 1 mA (IN at 0.8 V) is on; exactly 1.5 mA (IN at 0.3 V) has no notice; exactly 0.1 mA has one".
- `src/__tests__/relayInput.test.ts` - "IN wired only to a resistor that goes nowhere (floating) does not close the contact".

## Known limits

- The coil current (sheet: 71.4 mA at 5 V) is not drawn from VCC or JD-VCC, there is no JD-VCC pin and no flyback or transistor stage, and the input network does not load the IN net (a weak source on IN is not pulled down by the input current).
- The solved-IN rule applies to the active-low mode only, and the probe cannot follow a loop in which IN depends on this relay's own contact.
- Active-low with IN only on board pins that drive nothing (INPUT, INPUT_PULLUP, never configured, at reset) and nothing else on the net: the relay is OFF, because the optocoupler LED has no current path on a real module. If anything else sits on the IN net (a jumper or closed switch to GND or 5V, a resistor, a source), the solved voltage is followed instead. No notice is raised, since the result is the real one. A PWM or DAC pin follows the solved average voltage through the input stage. A net with both an output pin and a PWM pin (contention) takes the digital output rule (pinned by a test).
- Contact ratings (10 A) are not checked.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-26
