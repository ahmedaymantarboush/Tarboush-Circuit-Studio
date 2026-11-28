# Xtensa-path peripheral map (S5)

Status: mapping note only; this slice changes no code. Engine facts come from esp32sim
`docs/peripherals.md` and `docs/esp32.md` at the pinned commit b27f72a (engines/esp32sim/pin.json).
Our-side facts come from src/catalog/componentCatalog.ts, src/simulation/devices/ and
src/simulation/esp32sim/moduleAbi.ts on develop. Accuracy label for anything electrical: generic-model.

## The one fact that decides the mapping

The wasm ABI we consume (moduleAbi.ts REQUIRED_EXPORTS) is pad-level only: levels in
(`esp32sim_gpio_set_input`), cycle-stamped edges out (`esp32sim_gpio_events_take`/`_ptr`), pad state
and a PWM query. There is no I2C/SPI/UART/I2S transaction hook and no ADC inject in it.

Firmware on the esp32sim path runs inside the engine. It never calls the TS firmware-API callbacks
(`i2cBus`, `sdCard`, `i2sRouter` in simulationEngine.ts, consumed by cPythonRuntime.ts), so the bus
layer in src/simulation/devices/ (i2c.ts, spi.ts + sd.ts, i2s.ts) gets no transactions on esp32sim
kinds. A bus part wired to an Xtensa board is electrically present but nobody answers its bus: I2C
reads NACK, SPI MISO stays idle, a part's UART TX never reaches firmware RX. That is also what real
hardware does with a missing part, so the user cannot tell the two apart from inside the app.

## Engine peripheral state at the pin

| Block | esp32sim (S3, peripherals.md) | Classic (esp32.md) | Our parts that need it |
| --- | --- | --- | --- |
| I2C0/1 | full (IDF `i2c_master` command list, FIFOs, interrupts) | I2C0/1 | 15 i2c-device parts (adxl345, bh1750, bme280, bmp280, ina219, max30102, mpu6050, vl53l0x, ads1115, at24c256, ds3231-rtc, mcp23017, mcp4725, pca9685, pcf8574) plus the SDK modules mpu6050-gy521, ds3231-zs042, pn532 and the ov2640's SCCB |
| GP-SPI2/3 | partial: CPU-driven phases, upstream boards answer MISO through host hooks (not in our ABI), bounded GDMA TX, RX DMA not modelled | SPI2/3 with controller-local DMA, transaction-level only (no bit-level timing) | 6 spi-device parts: microsd-module, mfrc522-rfid, nrf24l01, sx1278-lora, mcp2515-can, hx711-loadcell |
| UART0-2 | partial: TX per byte to the console, RX FIFO from keyboard/scripts | three UARTs, event-driven RX | 6 uart-device parts: hc05-bluetooth, neo6m-gps, sim800l-gsm, max485-rs485, dfplayer-mp3, ftdi232-uart |
| I2S0/1 | partial: TX PCM capture, RX from host PCM | I2S0/1 RX per-controller PCM, no bit-level timing | speaker / INMP441 mic through our I2sRouter (interpreter path) |
| LEDC / RMT / MCPWM / PCNT | partial; outputs reach pads | LEDC 16 ch, PCNT 8, MCPWM0/1, RMT 8 ch TX (RX not implemented) | PWM-driven parts (servos, buzzers, LED drivers) and bit-banged parts like NeoPixel |
| LCD_CAM | partial: camera engine pumps frames from GDMA RX, image source comes from the upstream board model | camera via `--cam-image` | ov2640-camera |
| ADC | host-side `analog_set`/`adc_set_raw` exist (Rust/CLI), not in the consumed wasm ABI | same | every analog part on an esp32sim kind |
| TWAI | not modelled | not modelled | none (mcp2515-can is an SPI part) |
| WiFi / BT | WiFi MAC partial (blob, virtual AP/network, wifi-plan.md); BT not modelled | BT buffers only; radio registers faked | see the radio section |

Pad outputs already reach the solver through the bridge, which reports PWM duty/hz and turns faster
bit-bang into a window-average duty (the loss is documented in asyncRunner.ts). NeoPixel-class
bit-bang arrives as averages, not a waveform.

## Mapping per bus

1. **UART first.** The spike spikes/esp32sim/pins/uartPad.mjs already synthesizes pad edges from
   bytes and decodes them back (generic-model: synthesized at the configured baud, not captured from
   silicon). Wiring it between the engine and the uart-device parts closes the ledger gap
   mcu-uart-no-pad-edges and serves all six UART parts. No ABI change.
2. **I2C next.** Decode START/STOP/bytes from the cycle-stamped SDA/SCL edges the engine already
   reports and drive the existing slaves in devices/i2c.ts (18 named models including both OLEDs,
   plus a generic ACK device). Open questions for the slice: open-drain SDA (the part pulls a net the
   solver drives), clock stretching, and edge density at 400 kHz against the advance cadence.
   No ABI change.
3. **SPI needs an owner decision.** Only microsd-module has a transaction-level model (devices/sd.ts);
   mfrc522-rfid has an API-level UID read; the other four spi-device parts have no bus-side model
   anywhere. SPI clock rates make TS edge decode unrealistic at real time, so SD over esp32sim means
   an engine-side MISO hook (a local ABI patch under the engine-patch rule: local only, no upstream
   PR without the owner).
4. **I2S stays on the interpreter path.** Audio-rate edges cannot be decoded in TS and the engine
   captures PCM itself. Audio parts are not mapped for esp32sim kinds unless the owner asks for
   engine work.
5. **Camera and ADC inject are ABI extensions.** An ov2640 frame source and host analog input both
   exist upstream (board image source, `analog_set`) but not in the consumed ABI; same engine-patch
   decision as SPI.

## Radio: two models, one board

esp32sim carries its own WiFi (MAC model plus a virtual AP and network, driven by the unmodified
blob). Our RadioEngine is a separate API-level model (docs/notes/radio-engine-api.md): generic-model,
visual-only, shipped on the interpreter path. The plan's S5 rule: one radio model per board, labelled,
never mixed. WiFi/BLE is not owner-approved for the Xtensa path, so this note changes nothing there.

Proposal for the owner (recorded, not decided): esp32sim kinds ship with no radio, the engine MAC
left unmapped, until the owner picks. If radio is ever enabled on an esp32sim kind, use exactly one
model per board kind and put the model's label on the card. BLE is a gap either way: the engine
models none and ours does central role only.

## Order proposed for later slices

UART pad edges, then I2C edge decode, then the owner decisions (SPI/camera/ADC engine hooks, radio),
then SD/SPI and camera. I2S stays interpreter-only by default.

## Cross-references

- Known gaps: mcu-uart-no-pad-edges, xtensa-bus-parts-no-answer (recorded with this note).
- Plan: docs/notes/xtensa-real-firmware-plan.md, S5.
- Engine state: esp32sim docs/peripherals.md and docs/esp32.md at b27f72a.
- Radio engine: docs/notes/radio-engine-api.md.
