# Firmware open gaps (not verified, not implemented)

Each item is listed in docs/ledgers/known-gaps.json as open, owner firmware. None of them has been checked on real hardware or against the real toolchain. Code locations are where the behaviour lives today.

| Gap | Where it lives |
| --- | --- |
| Pico A0 = GPIO 26 mapping not checked for Pico 2 and Badger | src/catalog/mcuCatalog.ts, tests in src/__tests__/analogRead.test.ts |
| EEPROM size of ATtiny84 and ATmega16A not looked up | src/catalog/mcuCatalog.ts, src/__tests__/eeprom.test.ts |
| Mega A6..A15 port and bit assignments not verified | src/catalog/mcuCatalog.ts |
| Plain char signedness per ESP32 variant not verified | src/simulation/cPythonRuntime.ts |
| RP2350 RISC-V build: arduino-pico keeps the long-returning round() macro; not modelled | src/simulation/cPythonRuntime.ts |
| ESP32 ADC half-scale reading differs per chip (DevKit about 3102, S3 about 2180, C3 about 2048), model values only | src/simulation/cPythonRuntime.ts, src/__tests__/analogRead.test.ts |
| digitalRead() of an OUTPUT pin returns the external voltage, not the written level; unprobed on every board | src/simulation/cPythonRuntime.ts |
| NeoPixel setBrightness, ColorHSV, gamma32, rainbow are an independent model of the documented behaviour (generic-model): not compared against the library or a real strip | src/simulation/cPythonRuntime.ts |
| fw-ref-global-element-direct-read: a function with a reference parameter bound to a global array element or struct member, which also reads that same global directly inside the call, sees the old value until the call returns (reference parameters are copy-in/copy-out); a loud Sim notice covers the cases the checker can see | src/simulation/cPythonRuntime.ts (resolveRefTarget, checkRefAliasing), src/__tests__/refParams.test.ts |
| fw-ref-var-and-address: f(a, &a), the same variable passed by value or reference and by address in one call, is not aliased; not detected | src/simulation/cPythonRuntime.ts |
| fw-ref-same-element-two-subscripts: f(a[i], a[j]) with two reference parameters that can refer to the same element (i == j) is not aliased; not detected | src/simulation/cPythonRuntime.ts |
| pgm_read_word / pgm_read_dword on a float table return the numeric value, not the IEEE bits a real read would give (type punning through PROGMEM is not modelled) | src/simulation/cPythonRuntime.ts (pgm_read_*), src/__tests__/pgmspace.test.ts |
| pgm_read_float on an int table returns the numeric value, not the integer's bits reinterpreted as a float | src/simulation/cPythonRuntime.ts (pgm_read_*) |
| sizeof(struct) layout: AVR packed (GCC avr.h BIGGEST_ALIGNMENT 8 bits, opened) and RISC-V ESP32-C3 (psABI RV32 table, opened) are sourced; Xtensa members keep natural alignment per GCC xtensa.h (no override, opened) but the 8-byte alignment of double and long long is inferred, and Pico (ARM) and ESP8266 (Xtensa lx106, not looked up separately) are not sourced; none checked against a real compiler; bit-fields, nested unions, enum members and non-literal array sizes are loud, not sized | src/simulation/cPythonRuntime.ts (structLayout), src/__tests__/structSizeof.test.ts |
| Preferences (NVS) and EEPROM contents live for the simulation run only; real flash keeps them across a reset or power cycle. Preferences 64-bit values, freeEntries and the partition argument are not modelled (loud) | src/simulation/cPythonRuntime.ts (invokePrefs, eepromMem), src/__tests__/preferences.test.ts |
| MicroPython: closures (a lambda or nested def using locals of the def around it) read 0; named on the Sim bus for lambdas, only partly for nested defs | src/simulation/cPythonRuntime.ts, src/__tests__/mpyDef.test.ts |
| MicroPython lists work for literals, index (negative too), len, append/extend/insert/pop/remove/index/count/clear/reverse, sort() of numbers, for-in over a list name, `in` / `not in`, `+`, `+=`, `*`, `*=`, `==`, truth tests, max/min of a number list, and `[x]*n`; a list is capped at 10000 items and printing is bounded (the simulator names the limit). Deep list `==` is bounded (depth 8, 5000 nodes) and a list that nests or cycle past that is named, not compared. `bool(list)` works and prints 1/0 (named). Text `+`, `+=` and `*` (capped at 10000 characters, named past that; a member name inherited from JS such as `__proto__`, `constructor` or `toString` is refused on any object, read, write or call) join and repeat like Python; `-` and other operators on text are not modelled. Reading or writing any list attribute (`l.length`, `l.foo = 1`) is named and changes nothing. Named on the Sim bus, not modelled: dict and set literals (a dict read or `in` on it gives nothing), tuples (`t = (1, 2)`, `a, b = ...`, `return a, b`), slicing, `sort(key=)`/`reverse=`, comprehensions and generators, for-in over a literal or call, a conditional expression `A if C else B` except as `x = ...` or `return ...`, `in` with operands more complex than a name, index, number, string or flat list | src/simulation/cPythonRuntime.ts |
| MicroPython: a call placed between two defs of the same name would use the first in Python; the last def is used everywhere (named on the Sim bus) | src/simulation/cPythonRuntime.ts |
| MicroPython: try/except, classes, nested-def scoping and tuple unpacking are not checked here | src/simulation/cPythonRuntime.ts |
| MicroPython: comparison results and True/False print as 1/0 instead of True/False (named on the Sim bus at each print) | src/simulation/cPythonRuntime.ts, src/__tests__/mpyNone.test.ts |
| MicroPython: range() with a step that is not a plain number uses step 1 (named on the Sim bus) | src/simulation/cPythonRuntime.ts |

Windows and macOS behaviour is separate and also unverified until a person runs it.
