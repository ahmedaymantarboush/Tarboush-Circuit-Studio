# Radio engine API (Wi-Fi + BLE, software-simulated)

Status: API published first; implementation follows on the same branch (p0/esp32-wifi-ble).
Source of truth: `src/simulation/radio/types.ts`.

Everything is **generic-model / visual-only**. Nothing is a real-device measurement:
RSSI, delays and responses come from the scenario the user declares. No real
network or Bluetooth hardware is touched. Panels must show `SIMULATED_LABEL`.
Windows/macOS: not run (UNVERIFIED). This is pure TypeScript with no OS code.

## Use
```ts
const radio = new RadioEngine(scenario);        // RadioScenario
const off = radio.subscribe(e => ...);          // RadioEvent stream
radio.wifi.state()  // WifiState        radio.wifi.packets() // PacketLogEntry[]
radio.ble.state()   // BleState
radio.advance(ms)   // virtual time; nothing happens in real time
```
- Connection state: `WifiState` (`conn`, `wlStatus`, `ip`, `lastDisconnectReason`) and `BleState`.
- Scanned networks: `WifiState.scan` and the `wifi-scan-done` event; BLE `discovered` / `ble-adv`.
- Packet log: `packets()` and `packet` events. Each entry is flagged `simulated: true`.
- Scenario: `RadioScenario` (virtual APs, virtual hosts, virtual BLE peripherals), deterministic.
- Codes: arduino-esp32 `wl_status_t`, ESP-IDF v5.4 disconnect reasons (201 no AP, 202 auth fail, ...).
