# BLE with the computer's own Bluetooth adapter: design note (no implementation)

Decision (Ahmed, relayed by Main 2026-11-25): no dongle. Talk to real BLE devices through the computer's built-in Bluetooth on Mac and Windows. If the machine has no usable Bluetooth, fall back to simulated BLE. Later Wi-Fi/BLE phase. Nothing here is built or tested.

## Sources actually opened
- Electron, "Device Access" (Web Bluetooth): https://www.electronjs.org/docs/latest/tutorial/devices
- Chrome, Web Bluetooth guide: https://developer.chrome.com/docs/capabilities/bluetooth
- MDN, `Bluetooth.getAvailability()`: https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/getAvailability
- @abandonware/noble README (Node central module): https://github.com/abandonware/noble
Not opened: Apple CoreBluetooth docs, Windows Bluetooth LE docs, Chromium source. Statements about those are marked inference.

## Two ways to reach the host adapter
1. **Web Bluetooth in the Electron renderer** (recommended to try first). Electron says developers must handle the `select-bluetooth-device` event on the webContents, and may use `ses.setBluetoothPairingHandler` for pairing on Windows or Linux that needs a PIN. Chrome's guide: Web Bluetooth is a subset available on Mac (Chrome 56) and Windows 10 (Chrome 70); it is for the Central role connecting to remote GATT servers; it needs a secure context and a user gesture for `requestDevice`. Inference: Chromium uses the OS Bluetooth stack, so no dongle and no native build step for us. Our custom `esp32sim-app://` scheme is registered `secure`, so it should count as a secure context (not tested).
2. **Node `@abandonware/noble`** in a separate, sandbox-free helper process. README: a central module (peripheral role is a different package, bleno); macOS, Linux, FreeBSD and Windows supported; macOS needs Bluetooth permission for the app; Linux needs privileges. On Windows the README documents `BLUETOOTH_HCI_SOCKET_USB_VID/PID` for a "custom hci-usb dongle". I did not find in what I read whether Windows uses the built-in adapter without a dongle, so treat noble on Windows as unproven for our no-dongle rule. It also needs a native module build per OS and Electron version, and a non-sandboxed process, which conflicts with our sandbox + contextIsolation rule unless isolated in its own helper.

Recommendation: prototype path 1 first (fits the sandbox rules, one code path on Mac and Windows). Keep path 2 as a fallback only if Web Bluetooth's chooser flow or missing features block us, and then in a separate helper process with a narrow message API.

## Adapter detection and states
`navigator.bluetooth.getAvailability()` resolves true when the browser can support Bluetooth because an adapter exists; MDN calls it "nominal": it is false when the Permissions-Policy blocks it, can be forced either way by user settings, and true does not mean `requestDevice` will succeed (adapter off, permission denied). So detection is a hint, never a promise.

UI states, one badge always visible in the BLE panel:
| State | Meaning | What the user sees |
|---|---|---|
| `real-ready` | availability true, adapter on, permission granted | "Real Bluetooth adapter" + Scan button |
| `real-needs-action` | adapter present but off, or OS/app permission missing, or user denied | plain reason + how to fix (turn Bluetooth on, allow in System Settings) |
| `simulated` | no adapter, or API unavailable, or user chose simulation | "Simulated BLE (no real radio)" in a different colour, never silently |
| `real-error` | a real connection failed mid-session | error + offer to switch to simulated |
Rules: never switch real to simulated silently; the state is in the project file so a saved circuit says which it used; a simulated result must never be presented as a real-device measurement (accuracy label `visual-only` or `ideal` for simulated BLE, per the project's labels).

## Honest limits of a host adapter vs the ESP32 radio
- A host adapter lets the app act as a **BLE central**: scan, connect to remote devices, read/write/notify GATT. Web Bluetooth is central-only by design (Chrome guide); noble is central-only (bleno is separate).
- It is NOT the emulated ESP32's radio. The simulated ESP32 firmware calling NimBLE/Bluedroid cannot be given the host adapter as its radio: no advertising as that ESP32, no raw HCI, no connection-event timing, no controller-level behaviour. Whether esp32sim's BLE model (its C3 BLE examples exist in the shipped firmware list) can be bridged to a real peer is unresearched and likely partial.
- Browser limits: user gesture and device chooser per connection (no silent background scan), service allow-list declared up front, scanning APIs are limited in Web Bluetooth, no control of connection interval or PHY, pairing prompts are OS-driven. (Chrome guide and Electron doc cover the chooser/gesture; the connection-parameter point is inference.)
- Timing is wall-clock and non-deterministic; it cannot be locked to simulated time. A circuit with real BLE cannot be replayed deterministically.
- Adapter capability varies per machine (BLE version, concurrent connections). Detect and show, do not promise.

## Security
Bluetooth is a device-permission surface. Keep it behind the same IPC guard (origin check) as the rest, handle `select-bluetooth-device` in the main process with a real chooser (do not auto-select the first device as the Electron example does), and ask before connecting. Electron checklist items on permission handlers apply.

## Open questions for the BLE phase
1. Does Web Bluetooth work inside our sandboxed `esp32sim-app://` window on a Mac and on Windows x64? (Needs a real Mac and Windows machine; neither has been available to us.)
2. Do we need Peripheral/advertiser features (ESP32 acting as a device that a real phone sees)? Host adapters via these APIs cannot do it; this would need a dongle or a different design, which Ahmed ruled out.
3. How does simulated BLE behave: pure software between two emulated ESP32s (esp32sim has multi-node networking for 802.15.4/Wi-Fi in its manifests), or scripted peripheral models?
