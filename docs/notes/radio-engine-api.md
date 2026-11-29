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

## Implemented (this branch)
- `RadioEngine` (src/simulation/radio/engine.ts): virtual-time Wi-Fi station (scan, connect, auth fail 202, no AP 201, DHCP, disconnect 8), fake internet (DNS/HTTP/NTP, offline AP), BLE central (scan, connect, read/write/notify with GATT property checks), packet log.
- Firmware wiring: Arduino `WiFi.begin/status/localIP/gatewayIP/subnetMask/dnsIP/SSID/RSSI/channel/scanNetworks/disconnect/isConnected/mode` and `esp_wifi_init/start/connect/disconnect/stop` in SourceFirmwareRuntime. Virtual time follows the firmware clock. Callbacks: `radioScenario()` (input), `onRadioEvent()` (output).
- Protocol monitor lines are prefixed `[SIMULATED]`.

## Known limits (not done yet)
- No project-file field for the scenario yet; without `radioScenario()` a single open AP "VirtualAP-2.4GHz" exists so old esp_wifi_connect() demos keep working.
- `esp_wifi_set_config` does not parse the config struct, so `esp_wifi_connect()` always targets the default AP. Arduino `WiFi.begin(ssid, pass)` is the full path.
- BLE engine exists and is tested, but firmware APIs (Arduino BLEDevice, NimBLE, esp_ble_*) are not wired yet. GATT server role (ESP32 as peripheral) is not implemented.
- HTTPClient/WiFiClient/MQTT are not wired to the fake internet yet; engine methods exist (resolve/httpRequest/ntp).
- Host bridge (real adapter) stays design only.

## Added: BLE scan, HTTPClient, WiFiClient (firmware)
- Arduino BLE scan: `BLEDevice::init/getScan/deinit`, `BLEScan->start/getResults/setActiveScan/stop`, `BLEScanResults getCount/getDevice`, `BLEAdvertisedDevice getName/getRSSI/getAddress/haveName/getServiceUUID`. The interpreter now parses `Class::method`.
- `HTTPClient begin/GET/POST/PUT/getString/getSize/end`: plain `http://` URLs against virtual hosts only. Returns -1 when Wi-Fi is down, the AP has no uplink, or the host is unknown; 404 for unknown paths. No TLS.
- `WiFiClient connect/connected/stop`: reachability check only. There is no byte stream (print/read are no-ops).
- Still not done: BLEClient connect/GATT from firmware, BLE server role, NimBLE API, MQTT. The panel states that MQTT and TLS are not simulated.

## QA fixes (HTTP, WiFiClient, BLE strings)
- POST/PUT/PATCH/DELETE send body and headers (`addHeader`) to the virtual host. A route can have `respond(req)`; `wifi.requests()` lists what hosts received.
- `?query` is split off before route lookup and logged in the packet detail.
- `https://` and port 443 are refused with -1/0 and a loud `notice` event (also a packet row "NOT SIMULATED", a protocol line and a `[SIM NOTICE]` serial line). No fake secure 200.
- `HTTPClient::errorToString` / `http.errorToString` return the real arduino-esp32 text (-1 "connection refused", ... -11 "read Timeout"), empty for non-errors.
- WiFiClient is a small byte stream: HTTP requests written with print/println/write get a response via available/read/readString/readStringUntil/peek; `HTTPClient::getStreamPtr` gives the response body as a stream. Any other protocol (MQTT, raw TCP) gets a loud notice and no reply.
- BLE: `getAddress().toString()` and `getServiceUUID().toString()` return the address / UUID.
- Packet logs keep the newest 2000 entries per face.
- WiFiClient send buffer is capped at 64 KB per connection. Beyond that without a complete HTTP request, data is dropped with one loud notice until the client reconnects.
- `BLEAdvertisedDevice.toString()` follows arduino-esp32 order: Name, Address, serviceUUID (each), rssi. Appearance, manufacturer data and txPower are not modelled. UUIDs print as the scenario string (e.g. 180d), not the 128-bit form.

## Added: mode flag and one network-request hook

- `RadioMode` (`'simulated' | 'real'`) on the engine: `mode()`, `setMode()`, and `WifiState.radioMode`. Only `'simulated'` exists in this build; the constructor and `setMode` refuse `'real'` loudly (the real-mode broker is design-only, `wifi-real-mode-design.md`, and approving that design did not authorize activation). `SIMULATED_LABEL` is only ever shown with `radioMode: 'simulated'`.
- One async network-request hook, `engine.net.request(req: NetRequest): number`, with a `net-done` completion event carrying `NetResult` (id, ok, status/body/headers or an error code, virtual time, `simulated: true`). This is the shape the future broker answers; the synchronous `wifi.httpRequest` stays for the interpreter path.
- Simulated behaviour: plain `http` against virtual hosts only, answered after the scenario latency on `advance()` (never synchronously, never in real time). `https` is refused with a `tls` error, a notice and a NOT SIMULATED packet row; no connection or a no-uplink AP gives `no-network`; an unknown host gives `dns`. A dynamic route's `respond(req)` runs at completion time.
- Pending requests are capped (`MAX_PENDING_NET` = 8). Over the cap the hook throws synchronously: an immediate loud refusal that retains nothing (no pending record, no timer, no `net-done`), so a request flood stays bounded and `advance` stays linear; one notice is emitted per cap episode plus a per-episode counter (`wifi.netRefusedCount()`) that resets when pending drains. A wifi stop, disconnect or reconnect completes pending requests with `no-network` immediately, at the abort moment, and cancels their timers outright: capacity, timer storage and the closures' captured request data are all freed at once, so an abort/retry flood retains nothing; no ghost result arrives at the original scheduled time. `engine.timerCount()` is a diagnostic for the retained-timer count.
- `NetErrorCode` is the design's map: `blocked | timeout | tls | dns | no-network | revoked`. `blocked`, `timeout` and `revoked` are only producible by a real broker; nothing in this build emits them (an over-cap request is refused with a throw, not a `blocked` completion).
- Not in this slice: firmware wiring of the hook (the interpreter keeps the synchronous path), MQTT, TLS, the project-file scenario field, and any host network use (no CSP change).
