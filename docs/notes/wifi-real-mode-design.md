# Wi-Fi real mode: design for Security review

Status: DESIGN ONLY. No code exists for this. Nothing here is active until Security approves it in writing. Nothing has been run on Windows, macOS or real Electron.

## 1. Decision being designed

Wi-Fi in a simulated MCU is REAL when the host has a real network and the user allows it for the project. It is SIMULATED when there is no network or the user has not allowed it. Simulation is always the fallback, and the default.

## 2. Modes

| Mode | Meaning | When |
|------|---------|------|
| Simulated | The radio engine (src/simulation/radio) answers from a built-in model. No host network use. | Default. No network. Toggle off. Any error in real mode. |
| Real | Firmware network calls are brokered by the desktop main process to the host's network, under the policy in section 4. | Only if all of: desktop app, a network is present, the per-project toggle is on, Security-approved build. |

The web build never has Real mode: the browser CSP stays as is and no code path to the host network exists there.

## 3. Where the code sits

- The renderer and the esp32sim worker never open sockets. The worker CSP stays `connect-src 'none'`. No CSP widening is proposed. If any step below seems to need one, it stops and goes to Security first.
- Real mode is a broker in the Electron main process (new file, desktop/netBroker.cjs) reached over a narrow IPC channel with a fixed message schema. The renderer sends "open request" messages. The broker validates, applies policy, performs the request, and returns bytes or an error code. The firmware never gets a raw socket.
- Scope of the first version: outbound HTTP and HTTPS GET/POST/PUT/DELETE, and MQTT over TLS or WebSocket, to allowlisted hosts. Not in scope: raw TCP/UDP, listening sockets, mDNS, captive portals, AP mode, ESP-NOW, anything inbound.

## 4. Safe by default

1. Toggle default: OFF, per project, stored in the project file as `wifi.realMode: false`. A project opened from a file, a sample or a share link always loads with it OFF, whatever the file says. Turning it ON is a user action in the app each session, with a confirm dialog naming the hosts the project wants. (This is the proposed default for Security to confirm or change.)
2. Allowlist: Real mode only reaches hosts the user adds to a per-project list, shown in the confirm dialog. Wildcards are not accepted. An empty list means nothing is reachable.
3. SSRF and local networks: after DNS resolution the broker rejects loopback (127.0.0.0/8, ::1), link-local (169.254.0.0/16, fe80::/10), private (10/8, 172.16/12, 192.168/16, fc00::/7), unspecified, multicast, broadcast, and IPv4-mapped IPv6 of any of these. Cloud metadata addresses (169.254.169.254 and the like) are covered by link-local. A per-project LAN opt-in is NOT offered in the first version.
4. DNS rebinding: the broker resolves once, validates the address, and connects to that exact address (pinned IP), sending the original host name for SNI and Host. Redirects are followed manually, at most 3, and each hop is re-resolved and re-validated against the allowlist. This is a ledger item: it needs a test with a local resolver returning a public then a private address.
5. Secrets: the broker never reads project files, env vars, the GitHub token or safeStorage. Authorization headers and URL credentials set by firmware are passed only to the allowlisted host they were sent to, stripped on redirect to a different host, and redacted in logs and the UI console (reuse desktop/redact.cjs). No request bodies are stored in the project or in crash reports.
6. Limits: max concurrent requests 4, max response 1 MiB, request timeout 10 s, total per-project 60 requests/min, no request when the app window is hidden for more than the session timeout (to be set by Security). Counters shown in the UI.
7. TLS: certificates are verified with the OS trust store. No option to disable verification. Certificate errors are returned to the firmware as a failed connection and shown in the UI. Plain HTTP is allowed only if the user ticks it per host, with a warning label.
8. MQTT: only mqtts:// or wss:// by default. Plain mqtt:// is per-host opt-in like plain HTTP. The broker checks topic and payload size limits. It does not store credentials.
9. Logging: every brokered request is listed in the UI (time, host, method, status, bytes), never headers or bodies.
10. Failure behaviour: any broker error, a policy block, or loss of network is reported to the firmware as an ordinary Wi-Fi/socket failure and shown in the UI. The mode does not silently switch to simulated in the middle of a session without a visible label change.

## 5. Mode label (UI), for Firmware and Frontend

The mode must be visible next to the Wi-Fi state on the board and in the firmware panel at all times, and it must change the moment the mode changes. Proposed strings (Egyptian Arabic to be reviewed by Ahmed):

| Key | English | Egyptian Arabic |
|-----|---------|-----------------|
| wifi.mode.simulated | Simulated Wi-Fi (no real network) | واي فاي تجريبي (مفيش شبكة حقيقية) |
| wifi.mode.real | Real network (internet is used) | شبكة حقيقية (بيستخدم الإنترنت فعلاً) |
| wifi.mode.realBlocked | Real network is on, but this request was blocked | الشبكة الحقيقية شغالة بس الطلب ده اتمنع |
| wifi.mode.noNetwork | No network found, using simulated Wi-Fi | مفيش شبكة، شغّال بالواي فاي التجريبي |
| wifi.toggle.label | Allow this project to use the real network | اسمح للمشروع ده يستخدم الشبكة الحقيقية |
| wifi.toggle.confirm | This project will contact: {hosts}. Continue? | المشروع ده هيكلّم: {hosts}. تكمّل؟ |
| wifi.badge.unverified | Real network mode has not been checked on this system | وضع الشبكة الحقيقية لسه ما اتجرّبش على الجهاز ده |

Frontend needs: a per-project toggle, host list editor, confirm dialog, mode badge, request list. Firmware needs: the radio engine to expose a mode flag and a single "network request" hook that the broker can answer, and an error-code map (blocked, timeout, TLS, DNS, no network).

## 6. Tests required before any activation (tests first)

- Policy unit tests for every blocked address class (including IPv4-mapped IPv6, decimal and octal IP forms, trailing-dot hosts, userinfo tricks like `http://allowed@evil`).
- DNS rebinding test with a controllable local resolver, and a redirect-to-private test.
- Secret-stripping tests on redirect.
- Limits tests (size, time, rate, concurrency).
- IPC schema fuzz test: malformed messages are rejected and never reach the network.
- A check that the web build and the esp32sim worker CSP are unchanged.
- A manual plan for a real desktop, with the usual result table. Windows, macOS and real Electron stay UNVERIFIED until a person runs it.

## 7. Open questions for Security

1. Confirm toggle default OFF per project and per-session re-confirmation.
2. Is a LAN opt-in ever acceptable? Proposed answer: no, not in v1.
3. Session timeout and rate numbers in section 4.6.
4. Whether plain HTTP/MQTT opt-in should exist at all in v1.
5. Whether the main-process broker needs its own utility process for isolation.

## 8. Ledger items to add when approved

DNS rebinding pinned-IP test; redirect re-validation; broker IPC schema; Real mode UNVERIFIED on Windows, macOS and Electron.
