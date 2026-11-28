# Validation card: OV2640 Camera Module (2.54 mm breakout)

## Part

- Catalog kind: `ov2640-camera`
- Manufacturer and part number: OmniVision OV2640 sensor on an Arducam-style 2.54 mm breakout board
- Package / dimensions source: Arducam product page pin table (20 header pins). Body size on screen is a drawing, not to scale.

## Accuracy label

`generic-model`

## Sources

- Arducam 2MP OV2640 camera module page (20-pin table), https://www.arducam.com/blog/product/2mp-ov2640-camera-module/, vendor product page, accessed 2026-11-26. Also listed in docs/ledgers/sources.json.
- OV2640 Camera Module Hardware Application Notes 1.04 (SCCB gating on PWDN/RESET, D9:D2 for 8-bit DVP), https://w.electrodragon.com/w/images/1/1b/OV2640_Camera_Module_Hardware_Application_Notes_1.04.pdf, vendor app note, accessed 2026-11-26.
- Pin list cross-checked in docs/notes/module-variants-pinout.md (branch p0/component-audit).

## Model

Two halves. (1) SCCB register slave at 0x30 on the I2C bus (bank select at 0xFF; sensor bank reports
PID=0x26, VER=0x42, MIDH=0x7F, MIDL=0xA2; no read auto-increment, matching the chip). The interface
answers only when powered, PWDN is low and RESET is not held low; the breakout's on-board pulls
(PWDN down, RESET up) apply when those pins are unwired. (2) DVP frame path on the existing
esp32-camera VirtualCamera: the sensor spec (pin map) is DERIVED FROM THE WIRING, so esp_camera_init
probes successfully only when the sketch's pin config matches the actual nets, and frames flow on the
same host-frame path as on-board cameras. Spec d0..d7 map to the breakout's D2..D9 (8-bit DVP reads
the sensor's D9..D2). Art and geometry by Frontend (p0/art-ov2640).

## Test cases

- src/__tests__/ov2640Behavior.test.ts: Wire scanner finds 0x30 when wired and powered, not when PWDN
  is high or RESET is wired low; PID/VER/MID read over Wire; deriveCameraSpec maps part pins to GPIOs
  through nets; esp_camera_init succeeds on a devkit only with config pins matching the wiring and
  fails 0x105 on a wrong XCLK; a frame is captured and returned.

## Known limits

- Supply loss: the model retains its configuration registers when the supply drops and returns (powered() only gates the bus), so the real part's power-on reset is not modelled. Ledger entry `i2c-models-keep-state-across-supply-loss`.
- Register file is minimal (ID registers + generic storage); sensor tuning registers do not change images.
- DVP signaling is modeled at the driver level (config-vs-wiring), not per-pixel clocks.
- The 24-pin FPC form (as on ESP32-CAM boards) is a different footprint, not drawn here.

## Status

reviewed, reviewer: Circuit simulation team, date: 2026-11-26
