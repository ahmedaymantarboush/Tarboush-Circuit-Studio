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
| NeoPixel setBrightness, ColorHSV, gamma32, rainbow not implemented (loud notice) | src/simulation/cPythonRuntime.ts |

Windows and macOS behaviour is separate and also unverified until a person runs it.
