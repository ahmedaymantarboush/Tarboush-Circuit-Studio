# MCU emulation team: official docs study (ESP32 area)

Date: 2026-11-25. Only pages I actually fetched and read are listed as sources. Anything not listed was not read.

## Sources opened
- ESP32-S3 Series Datasheet, PDF hosted copy (Elecrow): https://www.elecrow.com/download/product/DTE32109M/esp32-s3_datasheet.pdf
  (read: pin table with ADC1/ADC2 channels, DC Characteristics table). Version of this copy not checked; the Espressif original is the one to cite in releases.
- ESP32-S3 Datasheet, Espressif online edition: https://documentation.espressif.com/ESP32-S3_Datasheet_En.html
  (the fetch returned the table of contents and sections, but I did not find the DC table text in it; I did not rely on it for numbers).
- ESP-IDF GPIO API reference for ESP32-S3: https://docs.espressif.com/projects/esp-idf/en/latest/esp32s3/api-reference/peripherals/gpio.html
- Electron security tutorial: https://www.electronjs.org/docs/latest/tutorial/security
- esp32sim docs in the pinned checkout (docs/web-ui.md, docs/wasm.md, docs/cli.md) and its sources, read earlier in phase 1 and 2.
- NOT read: ESP32-S3 Technical Reference Manual (not fetched), the ESP-IDF ADC oneshot page (fetch returned nothing), ESP32/C3 datasheets.

## What the docs confirm
- Input thresholds: VIH min 0.75 x VDD, VIL max 0.25 x VDD (S3 datasheet, DC Characteristics, 3.3 V 25 C). `pins/pinBridge.mjs` now uses these and cites them. They are limits, not a switch point; the band between them is undefined, so our hold-previous-level hysteresis is a modelling choice, labelled as such.
- S3 pad set: IDF GPIO page says 45 pins, GPIO0 to GPIO21 and GPIO26 to GPIO48. The patched emulator reports exactly those pads as existing (gate: `pin-bridge-chips-check.mjs`).
- S3 ADC pads: datasheet pin table puts ADC1 on GPIO1 to 10 and ADC2 on GPIO11 to 20 (read for IO4 to 7 and IO15, 16 in the excerpt; the rest from the same table). `adc_set_raw` accepts GPIO1 and rejects GPIO21 on the S3 emulator.
- IDF GPIO page: IDF drivers do the pin configuration for peripherals; pull resistors are set through gpio_config. Our firmware-visible pull state follows IO_MUX bits, consistent with this.
- Electron checklist items we already meet: contextIsolation on, sandbox on, nodeIntegration off, CSP with a restrictive script-src, custom protocol instead of file://, navigation and window.open denied, no webSecurity disable.

## Where our code disagreed with the docs, and what I did
1. Checklist item "Validate the sender of all IPC messages": our two IPC handlers did not check the sender. Fixed with `worker/ipc-guard.cjs` and two gate checks (tests first, red then green). Gate: 27 checks.
2. Electron security checklist lists these we do not do yet: a session permission handler (we load only local content, so deny-all is cheap), Electron fuses, and "use a current Electron" (we pin ^33; current version not checked). Not changed; for the Security team.
3. `electron-main.cjs` used `--no-sandbox` on every OS. Now Linux-only, and the file is marked never-ship.
4. ESP32 classic: the IDF page says input-only pads 34 to 39 have no pull resistors. Our pin wrapper does not enforce or test that; unverified.
5. The classic emulator reported no pull-up on pad 1 (UART0 TX) after IDF boot while the S3 reports one. Not explained, not asserted.

## Finding that affects the circuit design
The console UART is modelled per byte, not per pad: running real S3 and classic hello_world produced zero edges on the UART TX pad in the pad edge log. So a serial line wired to another part in the circuit will not show waveform edges from esp32sim today. GPIO, hardware PWM (LEDC), and bit-banged pins do show.

## Windows and macOS validation
- Ahmed uses a Mac. `MAC.md` has run steps. I could not run it on macOS; the Linux run of the same scripts passes. The upstream scripts handle macOS (shasum, DYLD path for rust-lld).
- Windows is UNVERIFIED. Wine is not proof. Options, none done:
  1. A Windows x64 VM or cloud machine (spend decision for Ahmed).
  2. A Windows VM on his Mac: on Apple Silicon this is Windows on ARM, which is not x64 and only weak evidence for x64 customers.
  3. Windows CI is disabled by project rule, so not used.
  4. Leave it labelled unverified (current state; `WINDOWS.md` says so at the top).
