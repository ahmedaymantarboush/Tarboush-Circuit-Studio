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

## Round 2: ADC, I/O ports, arduino-cli

Additional docs actually opened (2026-11-25):
- https://www.microchip.com/content/dam/mchp/documents/MCU08/ProductDocuments/DataSheets/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf (the fetch returned only the first ~50 KB: pin configuration and the AREF pin description. The ADC and I/O Ports chapters were NOT in what I could read.)
- https://developerhelp.microchip.com/xwiki/bin/view/products/mcu-mpu/8-bit-avr/structure/adcvref/
- https://onlinedocs.microchip.com/oxy/GUID-FA376641-F912-4E26-9F61-76DDF7ECD009-en-US-4/GUID-A5D3FA0A-47B5-4D5D-80C8-2A3D2D880C75.html (ADMUX REFS table; this is the ATmega328PB page)
- https://onlinedocs.microchip.com/oxy/GUID-FA376641-F912-4E26-9F61-76DDF7ECD009-en-US-4/GUID-317B44EB-2E5E-44CC-8F92-9D97E7F67878.html (ADC overview; 328PB)
- https://onlinedocs.microchip.com/oxy/GUID-0EC909F9-8FB7-46B2-BF4B-05290662B5C3-en-US-12.1.1/GUID-A0C9809B-E7D8-44B8-B6DF-0B057E5DDFB3.html (megaAVR I/O ports, Table 17-1)
- https://arduino.github.io/arduino-cli/1.6/ and https://arduino.github.io/arduino-cli/1.6/commands/arduino-cli_compile/

Caveat: the register tables above are from Microchip pages for the ATmega328PB and a generic megaAVR I/O chapter, not the 328P datasheet's own ADC chapter. The REFS and port-pin tables are the same family design, but this is a stated assumption, not a verified 328P page.

| Doc statement | Our code |
|---|---|
| ADMUX REFS[1:0]: 00 = AREF (internal reference off), 01 = AVCC, 10 reserved, 11 = internal 1.1 V. | avr8js implements all three (adcReferences in its adc.js). We only fed AVCC. Now AREF is read from the AREF pin (unconnected AREF falls back to the board voltage; on a real chip it is undefined). Tests: avrRunner (1.1 V, AREF, fallback). |
| ADC range is GND to the AREF voltage minus 1 LSB; 10-bit result, left-adjust via ADLAR. | avr8js matches (tests use ADLAR). |
| If a fixed voltage is on AREF, the other reference options must not be used (they short to it). The first conversion after switching reference may be inaccurate. | Not modelled. We do not detect the short, and we do not model the bad first conversion. Acceptable for a teaching tool; should be a labelled limitation. |
| Table 17-1: DDxn=0, PORTxn=1, PUD=0 gives input with pull-up. PUD=1 (MCUCR) makes it tri-state. | Pull-up follows pin mode from avr8js. Whether avr8js honours MCUCR.PUD is not verified. No test. |
| The Uno AREF pin exists next to D13. | The Uno definition had no AREF pin. Added (right header, before D13). pinouts.test.ts updated. This changes the board outline by one pin. |
| arduino-cli compile takes `-b <fqbn>` (e.g. arduino:avr:uno), `--build-path`, `--output-dir`, `--export-binaries` and produces binaries. | We do not compile. The Build tab now says so. A real build path would shell out to arduino-cli compile with an FQBN. That needs a native/desktop host, not the browser. |
