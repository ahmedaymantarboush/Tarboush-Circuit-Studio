# Firmware docs review (AVR / Arduino API)

Docs actually opened (fetched 2026-11-25):
- https://raw.githubusercontent.com/wokwi/avr8js/main/README.md
- https://docs.arduino.cc/language-reference/en/functions/analog-io/analogRead/
- https://docs.arduino.cc/language-reference/en/functions/digital-io/pinMode/
- https://docs.arduino.cc/learn/microcontrollers/digital-pins/

Not opened: ATmega328P datasheet, arduino-cli docs, ESP-IDF docs, Wire/I2S references. Nothing here is claimed about them.

## What the docs say, and our code

| Doc statement | Our code |
|---|---|
| avr8js "only implements the AVR CPU core"; the app supplies machine code and "functional simulations of any external hardware" (glue code). | Matches. Avr8HexRunner is the glue: pin levels, ADC feed, USART. The pull-up and ADC gaps fixed in PR #3 were glue gaps, which is where the README says the burden sits. |
| avr8js targets the ATmega328p; other AVRs (2560, ATtiny) are possible but need configuration. | We label ATmega328P as the supported AVR. Mega2560/ATtiny claims on the downloads page ("cycle-accurate ATmega328P / Mega2560 / ATtiny") are not verified by our tests. Only the 328P has hand-assembled tests. |
| analogRead maps 0..operating voltage to 0..1023 (10 bit). Default reference is operating voltage; analogReference() changes it. | Matches after PR #3 (AVCC = board operatingVoltage, 10 bit). analogReference() (INTERNAL 1.1 V, EXTERNAL) is not modelled. Reading with another reference gives wrong counts. |
| INPUT mode "explicitly disables" the pull-up; INPUT_PULLUP enables it. | The solver only stamps a pull-up for mode input_pullup (spiceSolver.ts ~L467), so INPUT disables it. Matches. |
| Built-in AVR pull-up is 20-50 kOhm (guaranteed range); a pull-up can dimly light an LED. | The solver uses 45 kOhm. Inside the range. The dim-LED effect follows from the stamp. Label: generic-model. |
| Inputs look like about 100 MOhm. | Not modelled (floating inputs). Minor. |

## Changes this suggests
1. Say "ATmega328P" only for cycle-level claims; put Mega2560/ATtiny under experimental until tests exist.
2. Add analogReference() support or document it as unsupported.
3. Pull-up value: keep 45 kOhm but note the 20-50 kOhm range in the part's accuracy label.
