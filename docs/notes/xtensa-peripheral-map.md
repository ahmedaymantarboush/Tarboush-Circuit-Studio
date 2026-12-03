# Xtensa-path peripheral map (S5)

Status: mapping note only; this slice changes no code. Engine facts come from esp32sim
`docs/peripherals.md` and `docs/esp32.md` at the pinned commit b27f72a (engines/esp32sim/pin.json).
Our-side facts come from src/catalog/componentCatalog.ts, src/simulation/devices/,
src/simulation/esp32sim/moduleAbi.ts and src/simulation/esp32sim/wasmEmu.ts on develop.
Accuracy label for anything electrical: generic-model.

## The consumed ABI, and what it means for parts

The consumed ABI (moduleAbi.ts REQUIRED_EXPORTS plus the optional serial exports wasmEmu.ts uses)
is pad-level for GPIO - levels in (`esp32sim_gpio_set_input`), cycle-stamped edges out
(`esp32sim_gpio_events_take`/`_ptr`), pad state and a PWM query - plus one byte-stream transport:
the console UART. `esp32sim_out_take`/`_kind`/`_ptr`/`_len` drain engine output per slice
(takeSerial, posted as worker `serial` messages) and `esp32sim_in_text` injects bytes into the UART
RX FIFO (sendSerial, worker `serial-in`). There is no I2C/SPI/I2S transaction hook and no ADC inject.

Firmware on the esp32sim path runs inside the engine. It never calls the TS firmware-API callbacks
(`i2cBus`, `sdCard`, `i2sRouter` in simulationEngine.ts, consumed by cPythonRuntime.ts), so the bus
layer in src/simulation/devices/ (i2c.ts, spi.ts + sd.ts, i2s.ts) gets no transactions on esp32sim
kinds. Consequences per bus:

- I2C/SPI/I2S parts get nothing: reads NACK, MISO stays idle, no audio clock reaches a part. That is
  also what real hardware does with a missing part, so the user cannot tell the two apart in-app.
- UART bytes DO cross the ABI, between the engine and the app's serial monitor. What the console
  transport does not carry: baud or frame timing (bytes only), pad routing (which GPIO the firmware
  mapped TX/RX to), and any delivery to wired parts. Board-to-board byte routing over TX-pin wires
  exists on the interpreter path (simulationEngine -> sendSerialRx); on the esp32sim worker path the console text reaches the same source-less monitor
  callback (chunks merged to plain text, no per-chunk source), so it feeds that forwarding too: not pad-accurate, not source-preserving.

## Engine peripheral state at the pin

| Block | esp32sim (S3, peripherals.md) | Classic (esp32.md) | Our parts that need it |
| --- | --- | --- | --- |
| I2C0/1 | full (IDF `i2c_master` command list, FIFOs, interrupts) | I2C0/1 | 15 i2c-device parts (adxl345, bh1750, bme280, bmp280, ina219, max30102, mpu6050, vl53l0x, ads1115, at24c256, ds3231-rtc, mcp23017, mcp4725, pca9685, pcf8574) plus the SDK modules mpu6050-gy521, ds3231-zs042, pn532 and the ov2640's SCCB |
| GP-SPI2/3 | partial: CPU-driven phases, upstream boards answer MISO through host hooks (not in our ABI), bounded GDMA TX, RX DMA not modelled | SPI2/3 with controller-local DMA, transaction-level only (no bit-level timing) | 6 spi-device parts: microsd-module, mfrc522-rfid, nrf24l01, sx1278-lora, mcp2515-can, hx711-loadcell |
| UART0-2 | partial: TX per byte to the console, RX FIFO from keyboard/scripts; our adapter consumes exactly this transport | three UARTs, event-driven RX | 6 uart-device parts, receive side wired: hc05-bluetooth, neo6m-gps, sim800l-gsm, max485-rs485, dfplayer-mp3, ftdi232-uart |
| I2S0/1 | partial: TX PCM capture, RX from host PCM | I2S0/1 RX per-controller PCM, no bit-level timing | speaker / INMP441 mic through our I2sRouter (interpreter path) |
| LEDC / RMT / MCPWM / PCNT | partial; outputs reach pads | LEDC 16 ch, PCNT 8, MCPWM0/1, RMT 8 ch TX (RX not implemented) | PWM-driven parts (servos, buzzers, LED drivers) and bit-banged parts like NeoPixel |
| LCD_CAM | partial: camera engine pumps frames from GDMA RX, image source comes from the upstream board model | camera via `--cam-image` | ov2640-camera |
| ADC | host-side `analog_set`/`adc_set_raw` exist (Rust/CLI), not in the consumed ABI | same | every analog part on an esp32sim kind |
| TWAI | not modelled | not modelled | none (mcp2515-can is an SPI part) |
| WiFi / BT | WiFi MAC partial (blob, virtual AP/network, wifi-plan.md); S3: no hardware BT/RF model | WiFi registers faked (S3 peripherals.md; unverified for classic); classic: a virtual VHCI/HCI LE controller behind `--ble` - one link, MTU 23, no pairing (esp32.md, EX228) | see the radio section |

Pad outputs already reach the solver through the bridge, which reports PWM duty/hz and turns faster
bit-bang into a window-average duty (the loss is documented in asyncRunner.ts). NeoPixel-class
bit-bang arrives as averages, not a waveform.

## Mapping per bus

1. **UART first (landed).** The console byte transport reaches the app; the worker frames it on the
   chip's U0TXD pad and `src/simulation/esp32sim/uartRoute.ts` decodes those pad edges back to bytes
   and delivers them to the uart-device parts whose RX pin is on that pad's net (generic-model:
   synthesized at the caller's baud, not captured from silicon). Defaults: the pad is the board's
   U0TXD pin (S3 GPIO43, C3 GPIO21, classic GPIO1, from the pin tables that cite their vendor
   sheets) and the baud is the ESP-IDF console default 115200. Bounds: 64 KiB per link per drain,
   64 KiB per part inbox, a pending-edge cap that drops the stream whole rather than decode a
   misaligned one, and every loss counted. Proven on the real engine by
   `src/__tests__/esp32simUartPadWasm.test.ts` (classic hello: 2935 console bytes -> 17022 pad edges
   on GPIO1 -> decoded back identical -> a NEO-6M wired to the pad holds the text). Still open, all
   tracked in xtensa-bus-parts-no-answer: a part's own answer (its TX back to the MCU RX) needs the
   part models; the firmware's configured console baud is not readable from the engine, so pad timing
   is only right when the firmware's baud matches the one used; the supply gate is a 1.7 V module
   floor, not each module's own minimum (UNVERIFIED per module). A second UART (U1/U2, e.g. classic
   TX2 on GPIO17) is not routed: only UART0 has a pad the worker frames onto.
2. **I2C: a proposal that needs a spike, not a settled plan.** The idea is to decode START/STOP/bytes
   from the cycle-stamped SDA/SCL edges the engine reports and drive the existing slaves in
   devices/i2c.ts (18 named models including both OLEDs, plus a generic ACK device) and the bme280/bmp280
   models in devices/bosch.ts. The unresolved
   problem: one advance runs a batch of engine cycles and edges are visible only after it returns,
   so an I2C slave could not answer ACK or read bits inside the batch that carries the transaction.
   Whether the hardware I2C's pad edges are usable for decode at all - and what batch size would
   have to be - is unanswered until spiked. Open-drain SDA, clock stretching and 400 kHz edge
   density are open questions on top.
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
blob). S3 has no hardware BT/RF model. Classic: the engine has a CLI-only virtual BLE controller (LE only, one
link, MTU 23, no pairing) that is not in the ABI we consume (esp32.md lines 71-90 at the pin).
Our adapter consumes neither the WiFi nor the BLE controller: they are never enabled. Our RadioEngine is a separate API-level model (docs/notes/radio-engine-api.md):
generic-model, visual-only, shipped on the interpreter path, WiFi station plus BLE central only.
The plan's S5 rule: one radio model per board, labelled, never mixed. WiFi/BLE is not
owner-approved for the Xtensa path, so this note changes nothing there.

Proposal for the owner (recorded, not decided): esp32sim kinds ship with no radio, the engine MAC
left unmapped, until the owner picks. If radio is ever enabled on an esp32sim kind, use exactly one
model per board kind and put the model's label on the card. BLE stays a gap in our app either way
(central role only) unless the owner wants the upstream classic controller adapted.

## Order proposed for later slices

UART (transport routing, baud, pads, then part models), an I2C spike, then the owner decisions
(SPI/camera/ADC engine hooks, radio), then SD/SPI and camera. I2S stays interpreter-only by default.

## Cross-references

- Known gaps: mcu-uart-no-pad-edges, xtensa-bus-parts-no-answer (recorded with this note).
- Plan: docs/notes/xtensa-real-firmware-plan.md, S5.
- Engine state: esp32sim docs/peripherals.md and docs/esp32.md at b27f72a.
- Radio engine: docs/notes/radio-engine-api.md.
