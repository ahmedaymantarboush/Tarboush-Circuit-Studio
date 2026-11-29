# Real Wi-Fi/BLE mode: implementation plan for Security review

Status: PLAN ONLY. Nothing here is built or enabled. The owner asked for real Wi-Fi and BLE, not only simulated (Ahmed, WhatsApp 2026-11-29 05:33, relayed by Main). This plan follows the approved design (docs/notes/wifi-real-mode-design.md sections 4-6, ledger mcu-wifi-real-mode-design-only) and the BLE design note (ble-host-adapter-design.md). Approving this plan is not activation approval: implementation and its tests need Security's written approval of the exact SHA separately, and every build keeps Real mode locked until then.

Nothing has been run on Windows, macOS or real Electron. Those stay UNVERIFIED.

## 1. Supported entry point (explicit choice)

The product is web-first and the approved design is desktop-only, so the plan chooses the entry point explicitly:

- **v1 target: the web app plus a loopback bridge process on the user's machine.** A browser cannot open raw sockets or reach Bluetooth by itself, so the broker is a small local process the user starts. The browser talks to it over a WebSocket on 127.0.0.1.
- **v1.1 target: the desktop Electron app uses the same bridge**, unchanged, instead of a separate Electron utility process. One broker, one policy engine, one consent owner, one test suite. The approved design's utility-process layout is folded into this: the bridge IS the utility process, just shared between web and desktop.
- The web page itself never opens a network socket to anything but the app origins and the bridge. The esp32sim worker CSP stays `connect-src 'none'`; no worker CSP widening anywhere.

Rejected alternatives: two brokers (Electron utility process plus a web bridge) doubles the policy surface for no gain; a browser-only broker is impossible (no raw sockets in a page).

## 2. What runs where

- **Renderer (browser or Electron)**: the radio engine with its mode flag (today it refuses 'real' loudly; unchanged until approval), the async `engine.net.request` / `net-done` hook (already built and simulated), the mode badge and grant UI, and a thin bridge client. The renderer never touches the network directly and never holds a grant; it holds only a per-session capability (see 4).
- **Bridge process**: a Node process started by the user (`circuit-studio-bridge`), bound to 127.0.0.1 only. It owns: consent prompts, the grant store (memory only), the allowlist, the policy engine, DNS validation and peer pinning, TLS, byte/rate budgets, and the request log. It is process separation, NOT an OS sandbox: a flaw in it can reach what the user can reach. Docs and UI must not call it sandboxed.
- **Shared policy engine**: a pure TypeScript module with no I/O (URL canonicalization, IP/address rules, allowlist, grant model, budgets). The bridge and the tests both drive it; desktop and web get identical policy by construction.

## 3. What the user does

1. Every project and every run starts Simulated. Nothing about a project file, share link or renderer state is ever a grant.
2. The user starts the bridge (double-click or `npx circuit-studio-bridge`). The bridge prints a one-time session token (unguessable, 128-bit) to its terminal and listens on 127.0.0.1 on an ephemeral port it prints with the token.
3. In the app the user picks "Allow real network for this session" and pastes the token and port (or drops the small file the bridge offers to write, which contains both; the file is the same secret, user's choice). The app opens the WebSocket, presents the token once, and the bridge binds that token to this session.
4. The first time firmware code needs an origin, the bridge prompts in its OWN terminal: exact scheme+host+port, the methods (GET default; POST/PUT/PATCH/DELETE each a separate line), whether credentials will be used and which, and the real-world effects sentence from the design (even a GET has effects). The user answers y/n per line in the terminal. A browser page is never the consent surface.
5. The user can revoke at any time: Ctrl-C the bridge, type `revoke` in its terminal, close the project, or hide the window for 5 minutes (the app tells the bridge the window hid; revocation itself is enforced bridge-side). Revoke aborts every open request immediately and cancels every retained timer.
6. BLE (v1.2, Chromium only): the user clicks Scan, gets the browser's own device chooser (a real OS-level chooser, never auto-select), picks a device, and grants. The app never chooses for the user.

## 4. Loopback transport security (the bridge API)

The loopback listener is the new trust boundary. Controls:

- Bind 127.0.0.1 only. No LAN listen, ever; no option for one in v1.
- Every WebSocket upgrade and every HTTP request is checked: actual socket peer is loopback, Host header is exactly the bound host:port, and Origin is exactly the app origin (scheme, host and port; the Electron app's `esp32sim-app://` origin when the client is the desktop app). Null, missing, foreign, or list-valued origins are rejected. Credentialed and wildcard CORS are never emitted; the bridge answers no CORS preflight at all.
- The session token is required on the WebSocket handshake (subprotocol token or first message; not in the URL path, so it cannot leak via logs). Handshake without a valid token is closed. Tokens are per bridge run, held in bridge memory only, never written to project data, and die with the bridge.
- DNS rebinding and CSRF: the Host check pins the name browsers resolve to the bridge; the Origin check rejects cross-site pages; the token rejects anything that got past both. No state-changing GET exists on the bridge: every guarded operation is a JSON command message on the authenticated socket. Static routes serve nothing but a fixed "circuit-studio-bridge alive" string and never bypass the guarded socket.
- No grant minting from any local page: grants come only from the bridge terminal prompt (section 3 step 4). A renderer or page can request a grant; only the terminal can approve it.
- The web app's CSP: the bridge client needs `connect-src` to allow ws://127.0.0.1 and ws://localhost on the app origin only. This is a widening of the page CSP the approved design froze, and it is the single CSP change in this plan, flagged for Security to approve or reject. The worker CSP stays `connect-src 'none'` regardless. If Security rejects the page-CSP change, v1 falls back to the desktop app as the only entry point and the web app never gets Real mode.
- Chrome Private Network Access (public page -> loopback) can block or preflight the socket: UNVERIFIED against current Chrome on Linux headless in a way that proves desktop behaviour; listed in section 9. If PNA blocks the web path, the desktop app remains the working entry.

## 5. Network policy (carried from the approved design, unchanged)

The bridge enforces design sections 4.2-4.6 and 4.8 verbatim; the full text lives there and is not repeated here. The points Security asked this plan to restate:

- v1 protocol scope: public-internet HTTPS only. No MQTT, no WSS, no LAN, no metadata endpoints, no raw TCP/UDP, no listeners, no inbound, no mDNS, no AP mode, no ESP-NOW. MQTT over TLS/WSS is deferred to a later version with its own budgets (design 4.5) and its own approval.
- Allowlist: scheme+host+port, no wildcards; empty list means nothing is reachable. GET by default; each mutating method is a separate grant line per origin.
- URL rules: no userinfo, no ambiguous IP syntax (decimal, octal, hex, short forms, trailing dots), canonicalize once.
- DNS: validate the whole answer set; one bad address fails the lookup; deny every non-global and special-use class including IPv4-mapped, 6to4, NAT64 and other embedded forms, CGNAT, link-local (cloud metadata), and zone ids. Pin the connected peer; keep the original host for SNI and the certificate check; re-resolve and re-validate on every reconnect; follow at most 3 redirects manually with full re-validation per hop; a cross-origin redirect on a credentialed request is refused; a redirect never upgrades a method past its grant.
- TLS: OS trust store, verification always on, no opt-out.
- No ambient authority: no proxy env, no PAC, no OS cookie jar, no OS client certificates; the broker builds a fixed header set; the firmware may set only an explicit allowlisted set (the exact list is an implementation deliverable for Security, denying Host, Connection, Upgrade, Transfer-Encoding, Content-Length, Proxy-*, Expect, TE).
- Budgets (design 4.5 numbers, confirmed or adjusted by Security before implementation approval): 4 active requests globally, 2 per board, 60/min per project with burst 10; body 256 KiB; response 1 MiB counted on the wire and after decoding; URL 2 KiB; headers 16 KiB each way; 10 s wall per request including redirects. Budgets count IPC copies, decoded bytes, retained abort timers and error notices, not just payload. Aborts cancel timers outright (no retained closures: the radio slice's flood lesson). Overload reporting is coalesced: one notice plus a counter per episode.
- Fail closed: any block, error, timeout, network loss, bridge restart or revoke is an ordinary Wi-Fi/socket error to the firmware (`blocked | timeout | tls | dns | no-network | revoked`, the existing NetErrorCode map), a Real-blocked/error badge in the UI, and never a simulated response. Failed mutations are never auto-replayed; the firmware sees the failure and decides. Run-local counters cannot reset the per-project budget.
- Secrets: the bridge never reads project files, env vars, tokens or safeStorage; grant credentials live in bridge memory for the session only; logs redact credentials in query strings, headers and error text (extend desktop/redact.cjs to query parameters); request/response bodies are never stored; the UI request list shows time, origin, method, status, bytes only.

## 6. BLE (v1.2 after Wi-Fi v1 lands; central only)

Browser reality (checked 2026-11-29): Web Bluetooth is Chromium-only - Chrome 56+ and Edge/Opera/Samsung Internet on desktop and Android support it; Safari (macOS and iOS, through Technology Preview) and Firefox (all versions) do not (caniuse.com/web-bluetooth; MDN calls it experimental and not Baseline). Chrome on iOS is WebKit, so no. In practice: BLE-real reaches Chromium users only; Safari and Firefox users get simulated BLE with a visible badge, never a silent fallback.

- Role: central/GATT client only, matching what Web Bluetooth and noble expose. No peripheral/advertiser mode, no raw HCI, no OS-wide pairing privilege, no background scan, no silent reconnect in v1.2.
- Chooser: the browser's own device picker, always from an explicit user gesture; never auto-select the first or a name-matched device; firmware cannot trigger or bypass the chooser.
- Grants: per device (stable device identity as the browser gives it), exact services and characteristics, and the allowed operations (read/write/notify); writes and pairing are a separately disclosed scope. A saved mode preference is not a device grant; each session re-grants.
- Hostile input: device names, advertising data and GATT bytes are untrusted content - length-bounded, validated, never trusted as identifiers beyond the session.
- Bounds: scan duration and result count, connection count, GATT attribute lengths, notification rate and queues, retry counts, and every retained callback are all bounded with exact numbers in the implementation plan; revoke/stop/project-close disconnects and removes listeners immediately.
- Data honesty: real device data never degrades to simulated inside an active Real run; a real disconnect is a Real-blocked/error state until the user explicitly switches.

Honest limit (owner-visible): the host adapter is a central/GATT bridge, not an emulated ESP32 RF controller. Firmware NimBLE/Bluedroid calls cannot drive the host radio as the ESP32's own controller. Section 7 states exactly which firmware APIs reach real in v1.

## 7. Honesty: which firmware APIs reach real

| Firmware API | v1 (Wi-Fi) | v1.2 (BLE) |
|---|---|---|
| HTTPClient GET/HEAD to allowlisted https origins | Real via bridge; everything else Real-blocked | - |
| HTTPClient mutating methods | Real only with the separate per-origin mutate grant | - |
| WiFiClient raw sockets, UDP, servers, mDNS | Refused loudly (`blocked`), documented as out of scope | - |
| MQTT | Not in v1 (refused `blocked`, documented) | - |
| NimBLE/Bluedroid central APIs | - | Refused loudly in v1.2: no firmware path to the host radio exists; app-side central scenarios (a real BLE peripheral presented as a circuit input) are a separate later slice |
| NimBLE/Bluedroid advertiser APIs | - | Refused loudly (host adapters cannot advertise as the ESP32) |

Simulation vs wall-clock: simulated `net-done` events complete on virtual time; real brokered requests complete in real time. The completion is stamped with real elapsed time, the radio engine clock stays virtual, and the doc and UI say so: firmware using `millis()` for network timeouts sees virtual time, so a slow real response can outlive a firmware timeout. That mismatch is inherent to mixing a virtual CPU clock with a real network and is shown on the mode badge tooltip. A real session is never deterministic and never replayable. A successful OS chooser or consent prompt is not proof the firmware wiring works; only the end-to-end firmware-to-response test is.

## 8. Slices and test plan (tests first, per design section 6)

1. **Shared policy engine** (pure TS, no I/O): URL/IP canonicalization, every denied address class including embedded forms, allowlist and grant model, budget counters. Negative tests for every class; mutation checks per rule. No network use anywhere; nothing can enable it.
2. **Bridge skeleton + IPC**: loopback bind, Host/Origin/token checks (positive and negative for each), malformed-message fuzz, no state-changing GET, static-route bypass attempts, token lifecycle. Injected fake transport; no real socket.
3. **Real transport**: pinned-peer HTTPS with OS trust, manual redirect chain, reconnect re-validation, decompression bomb cut, abort/revoke/timer-cancel floods. Tests drive a controllable resolver and a local TLS server through the transport's injected seams (the policy denies private addresses, so test fixtures inject the resolver/policy at the seam, never by weakening the engine).
4. **Consent and grants**: terminal prompt flow, grant binding to session/project/board/run, expiry (revoke, project close, quit, 5-minute hidden), GET-only default, mutate lines, grant-from-renderer ignored.
5. **Firmware wiring**: the async net hook answers HTTPClient through the radio engine; end-to-end firmware -> broker -> fake transport -> response; fail-closed cases (a) network loss, (b) revoke, (c) bridge restart, each proving no request leaves, firmware gets an error, UI shows Real-blocked/error, and no simulated data is returned; plus the start-up test (no bridge or no grant -> run starts Simulated and says so).
6. **BLE v1.2**: Web Bluetooth behind the same mode flag, chooser/gesture rules, hostile-input bounds, notification flood, disconnect/revoke cleanup. Linux headless proves none of the real adapter behaviour; see section 9.
7. **Enable switch**: the mode flag keeps refusing 'real' and the web build ships no bridge client until Security's written approval of the exact implementation SHA. Approval flips one constant plus its tests.

Every slice is its own branch, gates green on the pushed sha, reported with the sha.

## 9. What cannot be verified on Linux headless

- Windows and macOS anything; real Electron. All stay UNVERIFIED until a person runs them, with the usual manual result table.
- The Web Bluetooth chooser, permission flow and adapter behaviour (needs desktop Chrome with a real adapter; a Mac and a Windows machine per the BLE design note's open question 1).
- Safari and Firefox behaviour (no Web Bluetooth exists to test; the badge path is all that can be checked, in a real browser).
- Chrome Private Network Access enforcement against the loopback bridge from a public origin.
- Real BLE devices, real captive networks, OS trust-store differences, and the terminal consent UX on a real desktop.

## 10. What can go wrong (top items; full threat list lives with the implementation)

- Token leak: any local process holding the token can use the bridge within granted scope for the session. Mitigated by per-run tokens, terminal-only grant minting, immediate revoke, and the allowlist capping blast radius. Not mitigated: a malicious local process with user-level rights is outside this threat model (same as the approved design's process-separation statement).
- A hostile web page probes the bridge: rejected by the Host and Origin checks, then by the token; PNA behaviour is the open risk in section 4.
- Consent fatigue: a user trained to type y. Mitigated by per-origin lines and the mutate methods each needing their own line; not fully solvable.
- Bridge distribution: v1 runs from source (the repo) or a versioned npm package; binary signing is out of scope for v1 and flagged.
- Simulated data masquerading as real: prevented structurally (no simulated response can be produced on the Real path) and by the accuracy labels (simulated is never a real-device measurement).
