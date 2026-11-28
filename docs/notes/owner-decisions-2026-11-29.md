# Owner decisions of 2026-11-29: go, with recommended options

Source: the owner's WhatsApp message of 2026-11-29 01:05, sent in reply to a list of four open Circuit decisions (Wi-Fi/BLE, breadboard columns, CircuitCanvas.tsx change, radio model for bus parts): "ابدأ، متسألنيش تبدأ شغل ولا لأ، الباقي مش فاهمه" (start; do not ask me whether to start work; I do not understand the rest). The relay from the main agent read this as go on all four with the choice left to us. The owner's words say start and do not ask about starting; they do not name each item or approve any specific technical option, so each choice below is our recommendation, recorded for review, not an owner-approved option. The CircuitCanvas.tsx change in particular goes through the normal Security and QA review. Rules that stay: branches and PRs only, never main, reviews as before, accuracy over speed.

## 1. Wi-Fi and BLE for the ESP32 line: start

Choice: build in the order that keeps Simulated as the default and Real as an off-by-default, desktop-only, per-session opt-in, exactly as `wifi-real-mode-design.md` says.

1. Simulated radio first (radio engine API, `radio-engine-api.md`), wired to the ESP32 line through one network-request hook and a mode flag. No host network, no CSP change. This can start now.
2. Real Wi-Fi broker (utility process, main-process grant) is built tests-first from sections 4 to 6 of the design. It stays disabled in every build until Security approves the implementation and its tests in writing (the design says approving the design does not authorize activation). The owner's go starts the work, it does not replace that approval.
3. BLE: a host adapter is a central only and is not the emulated ESP32 radio (`ble-host-adapter-design.md`). Recommendation: simulated BLE between emulated nodes or scripted peripherals first, labelled `ideal` or `visual-only`; host-adapter BLE later, desktop only, behind a real device chooser. Peripheral/advertiser features on real radio stay out (the owner ruled out a dongle earlier).

Reasons: a simulated, deterministic radio gives the user a working, replayable result early, and the real-network part adds external effects (requests really leave the machine), so it gets its own separate gate. This does not exempt the rest: simulated firmware, the parser and ABI work, and BLE device access carry hostile-input, resource-limit and permission risks too, and each of those gets the normal Security review with its own tests.
UNVERIFIED: Real mode on Windows, macOS and real Electron until a person runs it.

## 2. Breadboard columns layout

The repository holds no written options for this choice. Recommendation: keep the standard half-size breadboard model (two rails per side, 5-hole columns split by the centre channel, numbered columns), because it matches a real board, so a circuit built here can be rebuilt on a real board, and the net model stays the same (each 5-hole group is one net). Any other column count or a custom width is a later option and not a default. The Frontend agent writes the layout spec from this before code, with a render check.

## 3. CircuitCanvas.tsx change

The owner said to start and not to ask about starting; the specific change is not yet written. Rules: the smallest change that does the job, in its own branch, no behaviour change outside it, a render or screenshot check, and the usual Security and QA review. No unrelated refactor of the file.

## 4. Radio model and ABI hook for parts on the bus

The repository holds no written options for this choice. Recommendation: a part on I2C, SPI or UART is modelled as a register and bus model, plus an explicitly chosen simulated backend where the part needs one (for example the radio peripherals in the catalog: nrf24l01, sx1278-lora, hc05). A simulated backend is chosen per part and labelled; no host radio is used by default, and any host radio access falls under decision 1 and its gate. The radio of the MCU itself (ESP32 Wi-Fi/BLE) is decision 1.

Two facts to keep straight, so this note is not read as more than it is:
- `BUS_MODELS` in `src/catalog/partCoverage.ts` is a coverage classification Set, not an execution path. The device models themselves live in `src/simulation/devices/`.
- The analog drive hook (`analog-drive-hook.md`) drives component nets in the solver. The current esp32sim ABI has only the GPIO pin bridge (`0001-wasm-gpio-pin-bridge-abi.patch`) and no analog ADC injection (see `xtensa-peripheral-map.md`). So the analog hook plus the GPIO patch does not deliver sensor or analog values into esp32sim. ADC and bus injection into the engine are future work that needs a reviewed ABI patch, a new provenance entry and its own tests; the existing ledger gaps stay open until then.

## Status

Decision record only. Nothing here changes code or enables a service. Each item above becomes its own reviewed branch.
