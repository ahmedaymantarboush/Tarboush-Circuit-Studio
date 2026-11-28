# Validation card: VS1838B 38kHz IR Receiver + Remote

## Part

- Catalog kind: `ir-receiver`
- Catalog name and part number: VS1838B 38kHz IR Receiver + Remote, VS1838B.
- Pins in the catalog: SIG (the sheet's OUT), GND, VCC. The ids are the catalog's; see the pin test below for what was checked against a sheet.
- Controls: "Remote button" (one of six NEC codes) and "Hold the key down".

## Accuracy label

`generic-model`

## Sources

- VS1838B infrared receiver datasheet (the file is titled TL1838), https://uelectronics.com/wp-content/uploads/2017/06/VS1838B-Infrared-Receiver.pdf, vendor-supplied, opened 2026-11-28 (listed in docs/ledgers/sources.json). Read: supply 2.7 to 5.5 V (recommended conditions and the table), carrier 38 kHz, ICC 0.8 mA typ and 1.5 mA max with no signal, VOL 0.2 V typ and 0.4 V max, VOH 4.5 V min at 5 V, output pulse width 500 to 700 us for a 600 us burst. Its pin drawing is not in the extracted text.
- NetSonic page, https://netsonic.fi/en/vs1838b-ir-remote-control-infrared-receiver-datasheet-and-pinout/, opened 2026-11-26: pin 1 OUT, 2 GND, 3 VCC; the same page contradicts itself later, so the pin order is UNVERIFIED.
- SB-Projects NEC protocol page, https://www.sbprojects.net/knowledge/ir/nec.php, opened 2026-11-28: 560 us bursts, bit time 1.125 ms for 0 and 2.25 ms for 1, address then inverted address then command then inverted command, LSB first, 9 ms burst and 4.5 ms space header, a final 560 us burst, a repeat frame (9 ms burst, 2.25 ms space, 560 us burst) every 110 ms while the key is held.
- Arduino-IRremote, https://github.com/Arduino-IRremote/Arduino-IRremote (README, src/ir_NEC.hpp, src/IRReceive.hpp, src/IRProtocol.h on master, opened 2026-11-28; MIT licence header, Copyright Ken Shirriff, Rafi Khan, Armin Joachimsmeyer). Facts taken from it so sketches behave the same: the decodedIRData field names, the decode_type_t enum values, the IRDATA_FLAGS_* values, the begin/decode/resume/end call names, the 50 us record resolution, the record shape (a gap entry, then marks and spaces) and the 8000 us silence before decode() is true. Provenance of the decoder: the first version of necDecode was written after reading ir_NEC.hpp and followed its control flow, so it was replaced. The current necDecode in src/simulation/necIr.ts is derived from the SB-Projects NEC page with its own structure; its 25 % tolerance is this project's choice. It is not claimed to be proven independent of the library. No library source is retained in the tree (only the facts listed above), so no copy of the MIT notice is included; if a reviewer finds retained library text, the notice must be added for that portion.
- The earlier catalog link (components101) is dead and was replaced.

## Model

- OUT (pin SIG) is an ideal source: the part's own VCC pin voltage when idle, its GND pin voltage during a burst. It drives only when VCC minus GND is 2.7 to 5.5 V and GND is wired. VOL 0.2 V typ and output impedance are not modelled.
- Choosing "Hold the key down" sends the NEC frame of the selected button (8-bit address, command and their inverses, LSB first; the catalog's 0xFF30CF style codes are the 32-bit value older IRremote versions print, first bit sent is the top bit, so 0xFF30CF is address 0x00 command 0x0C). While it stays held a repeat frame follows every 110 ms. A press that ends within the frame still sends the whole frame. The waveform is built from the SB-Projects timings and exposed as OUT over time.
- Firmware: `IrReceiver.begin(pin[, ...])`, `end()`, `decode()`, `resume()`, and `IrReceiver.decodedIRData.protocol, address, command, decodedRawData, numberOfBits, flags` with the IRDATA_FLAGS_IS_REPEAT flag and the protocol constants (a decoded frame reports NEC; numberOfBits is 32 on a full frame and 0 on a repeat frame, this model's own choice, not checked against the library). decode() is true only after the receiver pin is wired and powered, and only once the frame has ended and the 8000 us gap has passed; it stays true until resume(), like the library. The decoder is this project's NEC decoder over entries recorded in 50 us ticks. `end()` then `begin(newPin)` listens on the new pin.
- Calls not listed (printIRResultShort and other prints, send functions, raw buffers) are reported as unsupported and do nothing.

## Test cases

- `src/__tests__/necIr.test.ts`: the SB-Projects example frame (address 0x59 command 0x16), the repeat frame, the 110 ms period, the old-library code to address and command mapping, the decoder over standard, extended 16-bit address, repeat, wrong-length, wrong-header, wrong-bit-space, wrong-final-burst, bad command inverse and 25 % tolerance cases, OUT level over time, the 8000 us gap.
- `src/__tests__/irReceiver.test.ts` (9 tests): OUT idle high, low during the first burst and high in the header space, no drive under 2.7 V, no sketch sees an unwired pin, decoding a button (0x00 / 0x0C and 0x00 / 0x45), repeat frames every 110 ms with the repeat flag, decode() false before the frame has ended, decode() stays true without resume().
- `src/__tests__/pinouts.test.ts` - "ir-receiver catalog pins are OUT (id SIG), GND, VCC in the NetSonic order" (order UNVERIFIED against a datasheet drawing).

## Known limits

- The set of limits is on the ledger as `ir-receiver-api-gaps`: IRremote 2.x API, print helpers, protocols other than NEC (every frame decodes as NEC), NEC2 flag, microsecond reads of OUT with digitalRead or pulseIn, the demodulator's pulse stretch.
- Pin order OUT, GND, VCC comes from one third-party page that contradicts itself; treat as UNVERIFIED.
- The receiver is ideal: no ICC current draw model, no carrier-frequency or distance effect.
- Windows and macOS are unverified.

## Status

draft, reviewer: pending QA, date: 2026-11-28
