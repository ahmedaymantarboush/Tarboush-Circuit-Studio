# Wi-Fi real mode: design for Security review

Status: DESIGN ONLY. No code exists for this. Nothing here is active until Security approves it in writing. Nothing has been run on Windows, macOS or real Electron.

## 1. Decision being designed

Wi-Fi in a simulated MCU is REAL when the host has a real network and the user has granted real access for this session. Simulation is the default. The mode is chosen at exactly two moments: when a new run is initialized (no network or no grant means that run starts Simulated), and when the user explicitly selects a mode. After a run has started in Real mode, the mode never changes by itself. In an active Real run, loss of network, a revoked grant, a utility process restart or any broker error produces a Real-blocked/error state: no request leaves the machine, the firmware gets an ordinary Wi-Fi/socket error, and no simulated response is ever returned. Only an explicit mode change by the user, or a new run, selects simulation.

Approving this design does not authorize activation. Nothing is enabled until Security approves the implementation and the tests in section 6 separately.

Implementation status (2026-11-29, updated with slice 2): the shared policy engine (slice 1) is APPROVED at e9273e33 (Security agent verdict, Nov 29 06:52) and landed on develop as 903b851; the bridge core transport (slice 2: loopback listener, asset manifest, pre-upgrade bounds, token auth, consent queue, lease) is implemented in src/bridge/bridge.ts with real-socket tests and is in QA review. The plan that supersedes parts of this design is docs/notes/real-mode-plan-2026-11-29.md rev 3 (on branch p0/wifi-real-mode-v1): one loopback process serves app+broker, terminal consent, BLE deferred. Where this design says "utility process/broker" as separate pieces, the plan's single-process deployment wins. No slice enables Real mode; the firmware hook still refuses 'real'.

Firmware wiring (slice 5, netClient and the bridge net path) landed with engineering review only (two QA reviewers). Security has not reviewed it. Real mode is still refused everywhere. The renderer CSP does not allow ws://127.0.0.1:<port>, so netClient cannot run from the Electron renderer yet; that is left for the enable-switch decision and needs Security approval before any CSP change.

## 2. Modes

| Mode | Meaning | When |
|------|---------|------|
| Simulated | The radio engine (src/simulation/radio) answers from a built-in model. No host network use. | Default. Chosen when a NEW run starts with no network or no grant. Chosen on explicit user selection. Never entered by itself during an active Real run. |
| Real | Firmware network calls are brokered to the host network under section 4. | Only if all of: desktop app, a network is present, the user granted access this session, Security-approved build. |

The web build never has Real mode: its CSP stays as is and no code path to the host network exists there.

## 3. Where the code sits

- The renderer and the esp32sim worker never open sockets. The worker CSP stays `connect-src 'none'`. No CSP widening is proposed. If any step needs one, it stops and goes to Security first.
- Real mode is a broker in a separate Electron utility process (network and parsing live there, with least authority), reached from the main process over a narrow IPC channel with a fixed message schema. The renderer sends "open request" messages to main. Main validates them against the session grant, forwards to the utility process, and returns bytes or an error code. The firmware never gets a raw socket.
- The utility process is started with bounded resident memory and CPU, and restarted on failure (a restart aborts all open requests). This is process separation, NOT an OS sandbox: a flaw in it can still reach what the app's user can reach. The doc and UI must not call it sandboxed.
- Scope of the first version: outbound HTTPS requests, MQTT over TLS (mqtts) and over WSS as a protocol client (no raw WebSocket tunnel). Out of scope: raw TCP, UDP, listening sockets, anything inbound, mDNS, captive portals, AP mode, ESP-NOW.

## 4. Safe by default

### 4.1 Authority and consent

1. Authority is held in the main process, keyed to the validated local session (the app window the user is in). A project file, a share link, a renderer-side flag or anything else the renderer says is never trusted as a grant. Every project opens in Simulated mode.
2. Real access needs fresh consent each app session, given by the user in a native dialog the renderer cannot script. The dialog names: the exact origins with ports (for example `https://api.example.com:443`), the methods allowed, whether credentials will be used and which, and the real-world effects: the request really leaves this computer, and even a GET can have side effects on the service (logging, counters, actions triggered by a URL).
3. Default grant is GET only. Any mutating method (POST, PUT, PATCH, DELETE) and any MQTT publish is granted separately, per origin, in the same dialog, with its own line.
4. The grant is revoked on: user revoke, project close, app quit, and 5 minutes with the window hidden. A revoke aborts every open request and connection.
5. Limits of the hidden-window revoke: hidden or visible state is asserted by the renderer, so the 5-minute hidden revoke is advisory, protecting only against an honest idle renderer. A compromised renderer can claim to be visible. `revokeGrants()` gates future `isAllowed` checks only; aborting requests already in flight is wiring that belongs to the transport-connect slice, not the grants slice.

### 4.2 Allowlist and URL rules

5. The allowlist is scheme + host + port. No wildcards. An empty list means nothing is reachable.
6. HTTPS, mqtts and wss only. No plain HTTP, plain MQTT or ws, and no downgrade on redirect. URLs with embedded credentials (`user:pass@`) are rejected.
7. The host is canonicalized once. Ambiguous IP syntax (decimal, octal, hex, short forms, trailing dots, mixed IPv4-in-IPv6) is rejected, not interpreted.
8. No proxy environment variables, no PAC, no OS cookie jar, no OS client certificates. The broker builds a fixed set of headers. The firmware may add only an allowlisted set of headers (to be listed in the implementation, for Security review). The broker keeps no cookie jar.

### 4.3 Network targets (SSRF)

9. No LAN opt-in in v1. After DNS, every address in the answer set is validated, and any one failing makes the whole lookup fail. Denied: loopback, private (RFC 1918, fc00::/7), link-local (169.254.0.0/16, fe80::/10), CGNAT (100.64.0.0/10), unspecified, multicast, broadcast, benchmarking, documentation and reserved ranges, IPv6 special-use ranges, IPv6 zone ids, and IPv4-mapped, 6to4, NAT64 and similar embedded forms of any of these. Cloud metadata addresses fall under link-local. In short: only globally routable unicast addresses are allowed.
10. DNS rebinding: the connection is pinned to a validated peer address and the original host name is kept for SNI and certificate checking. The pin applies per connection and again on every reconnect (so a reconnect re-resolves and re-validates). Redirects are followed manually, at most 3, and each hop is re-checked against the allowlist and the address rules. Credentials are never sent across origins (a cross-origin redirect on a credentialed request is refused, not followed without credentials).

### 4.4 Secrets

11. The broker never reads project files, env vars, the GitHub token or safeStorage. Credentials the user gives for a grant are held in main memory for the session only, not written to the project, logs or crash reports.
12. Logs and UI redact credentials in query strings, headers and error text (reuse desktop/redact.cjs, and extend it to query parameters). Request and response bodies are not stored.

### 4.5 Limits

13. Requests: 4 active globally, 2 per board, 60 per minute per project with a burst of 10. Request body at most 256 KiB. Response at most 1 MiB, counted both on the wire and after decoding (decompression bombs are cut at the limit). URL at most 2 KiB. Request and response headers at most 16 KiB each. Total wall-clock 10 s per request, including redirects. All of these abort on Stop, board removal, project close, revoke and app quit.
14. MQTT: 1 connection per board and 2 globally. Topic at most 256 bytes. Payload at most 64 KiB. Publish rate 10 messages per second with a burst of 20. The inbound queue is bounded per connection at 64 messages and 256 KiB total queued bytes, and globally at 128 messages and 512 KiB. A single inbound message over 64 KiB is dropped. Inbound rate is capped at 20 messages per second per connection. When a bound is hit, new messages are dropped (oldest are kept), a drop counter is shown in the UI, and the firmware is told nothing was lost silently (a flagged error event). These numbers are proposals for Security to confirm before implementation approval.

### 4.6 TLS

15. Certificates are verified against the OS trust store. There is no option to disable verification. A certificate error reaches the firmware as a failed connection and is shown in the UI.

### 4.7 Failure behaviour (fail closed)

16. Any policy block, broker error, timeout, network loss or utility-process restart is reported to the firmware as an ordinary Wi-Fi/socket failure and shown in the UI with a short reason. The mode label stays "Real" and shows the error. It does not switch to Simulated. A user can switch mode, or start a new run in simulated mode.
17. Every brokered request is listed in the UI (time, origin, method, status, bytes). Never headers, bodies or query strings.

## 5. Mode label (UI), for Firmware and Frontend

The mode must be visible next to the Wi-Fi state on the board and in the firmware panel at all times, and it must change the moment the mode changes. Proposed strings (Egyptian Arabic to be reviewed by Ahmed):

| Key | English | Egyptian Arabic |
|-----|---------|-----------------|
| wifi.mode.simulated | Simulated Wi-Fi (no real network) | واي فاي تجريبي (مفيش شبكة حقيقية) |
| wifi.mode.real | Real network (internet is used) | شبكة حقيقية (بيستخدم الإنترنت فعلاً) |
| wifi.mode.realBlocked | Real network is on, but this request was blocked (still real mode) | الشبكة الحقيقية شغالة بس الطلب ده اتمنع |
| wifi.mode.noNetwork (shown at run start only) | No network found or no access granted: this run starts with simulated Wi-Fi | مفيش شبكة أو مفيش إذن: التشغيل ده بيبدأ بالواي فاي التجريبي |
| wifi.mode.realError | Real network error: {reason} (still real mode, not simulated). Network lost, access revoked or helper restarted: no requests are sent. | خطأ في الشبكة الحقيقية: {reason} (لسه وضع حقيقي، مش تجريبي) |
| wifi.toggle.label | Allow real network for this session | اسمح بالشبكة الحقيقية للجلسة دي |
| wifi.toggle.mutate | Also allow changes (POST, PUT, DELETE, MQTT publish) for {origin} | اسمح كمان بالتعديل (POST وPUT وDELETE ونشر MQTT) على {origin} |
| wifi.toggle.confirm | This session will contact: {origins}. Methods: {methods}. Credentials: {creds}. This sends real requests. Even a GET can have effects on the service itself (logging, counters, actions triggered by a URL). Allow? | الجلسة دي هتكلّم: {origins}. الطرق: {methods}. بيانات الدخول: {creds}. ده بيبعت طلبات حقيقية. حتى طلب GET ممكن يعمل أثر على الخدمة نفسها (تسجيل، عدّادات، أو إجراء بيتفعّل من الرابط). تسمح؟ |
| wifi.badge.unverified | Real network mode has not been checked on this system | وضع الشبكة الحقيقية لسه ما اتجرّبش على الجهاز ده |

Frontend needs: a per-session grant control (not a project setting), a native consent dialog owned by main, an origin list editor, a revoke button, a mode badge that also shows the last error, and a request list. Firmware needs: the radio engine to expose a mode flag and a single "network request" hook that the broker can answer, an async pending-request path (the current simulated httpRequest is synchronous, so a real request needs a request id and a completion event; the synchronous simulated path stays for Simulated mode), a new accuracy/mode value so the existing SIMULATED_LABEL is never shown in Real mode, and an error-code map (blocked, timeout, TLS, DNS, no network, revoked).

### 4.8 Implementation gates (must be specified exactly before implementation approval)

- The exact header allowlist the firmware may set. Deny `Host`, `Connection`, `Upgrade`, `Transfer-Encoding`, `Content-Length`, `Proxy-*`, `Expect`, `TE`, and any header that overrides routing or framing. The broker sets those itself.
- Grants and counters are bound in main to (project id, board id, run id). A new run gets new counters. A grant from another project, board or run is not honored.
- Redirects never use a method outside the grant (a GET grant cannot be turned into a POST by a redirect; 307 and 308 keep the original method, which must itself be granted).
- MQTT scope is explicit per grant: which topics may be subscribed, which topics may be published (publish needs the separate mutate grant), and the client id. Wildcard subscriptions are not granted by default.
- Reconnect attempts are bounded (at most 3 per connection per minute, exponential backoff), and each reconnect re-resolves and re-validates (4.3).
- The inbound queue and rate bounds in 4.5.
- Byte limits are enforced before buffering or decoding: a packet is rejected from its declared length without reading or decoding the whole of it.
- The memory budget counts topic and protocol overhead, in-flight data and every IPC copy (utility process, main, renderer), not just payload bytes.
- Drop and limit error events are rate-limited and coalesced, so a flood cannot turn into an error-event flood.
- MQTT QoS acknowledgements, retransmissions and retained messages obey the same size, rate and queue limits as ordinary messages.
- Run-local counters cannot reset or bypass the per-project 60 per minute budget or the global connection and reconnect caps. A new run does not get a fresh budget.
- After a helper restart, failed mutating requests and MQTT publishes are never replayed automatically. The firmware sees the failure and decides.

## 6. Tests required before any activation (tests first)

- Policy unit tests for every denied address class in 4.3 (including IPv4-mapped, 6to4 and NAT64 forms, CGNAT, documentation and reserved ranges, zone ids), ambiguous IP syntax (decimal, octal, hex, short forms), trailing-dot hosts, and userinfo tricks like `https://allowed@evil`.
- DNS tests that prove the actual peer IP used, the SNI and certificate host name, behaviour on redirects, and behaviour on reconnects (a controllable local resolver returning a public then a private address, and a mixed answer set where one address is denied).
- Redirect tests: private target, downgrade to plain HTTP, cross-origin credentialed redirect refused.
- Secret tests: no credentials in logs, errors, UI or crash reports, including query strings.
- Grant tests: a project file or renderer message claiming a grant is ignored; revoke on hidden for 5 minutes, project close and quit aborts open requests; GET-only default and separate mutate grant.
- Limits tests for every number in 4.5, including decompression bombs and MQTT backpressure.
- IPC schema fuzz test: malformed messages are rejected and never reach the network. The utility process restart test: open requests abort and the firmware sees an error, not simulated data.
- Fail-closed tests, each as its own test: (a) network loss during an active Real run, (b) grant revoked during an active Real run, (c) utility process restart during an active Real run. In each, no request leaves the machine, the firmware gets an error, the UI shows Real-blocked/error, and no simulated response is ever returned. Plus a start-up test: a new run with no network or no grant starts Simulated and labels it so.
- Gate tests for 4.8: header deny list, grant identity binding, redirect method rules, MQTT scope, bounded reconnects, inbound queue bounds.
- A check that the web build and the esp32sim worker CSP are unchanged.
- A manual plan for a real desktop with the usual result table. Windows, macOS and real Electron stay UNVERIFIED until a person runs it.

## 7. Security answers adopted (from review of the first version)

Toggle default off with fresh per-session consent held in main; no LAN opt-in in v1; limits as in 4.5; HTTPS, mqtts and wss only with verified TLS; process separation through a utility process, stated as not an OS sandbox; fail-closed errors; no raw WebSocket tunnel, no UDP, nothing inbound; logs redact query credentials and errors; design approval is not activation approval.

## 8. Ledger items to add when the implementation is approved

DNS pinned-IP test (peer IP, SNI, redirects, reconnects); redirect re-validation; broker IPC schema; session grant held in main; utility process is not an OS sandbox; Real mode UNVERIFIED on Windows, macOS and Electron.

## 9. Slice 5 status: firmware wiring (not activation)

What exists after slice 5 (all tests are in src/__tests__/bridgeNet.test.ts, netGrantSnapshot.test.ts, netClient.test.ts, netFailClosed.test.ts):

- Bridge net broker (src/bridge/bridge.ts). A `{type:'net', id, url, method}` frame is checked against the connection's own GrantBook on every request, then sent through `BridgeOptions.netTransport` (production default: `realFetch`). Cap: 8 in flight per connection. A duplicate in-flight id is blocked. Frames with a body or headers are refused as `blocked` (v1 sends neither). In-flight requests are aborted on `revokeGrants()`, disconnect, lease expiry, the 8h limit and the hidden kill. A revoke answers each aborted request `revoked` once. A late transport result after an abort is dropped.
- Replies carry `tRealMs` (real wall clock, from the bridge), body as base64. One reply must fit one frame (out-queue cap 64 KiB): a response whose whole encoded reply frame (envelope, headers and base64 body, measured in BYTES, not characters) would exceed 60000 bytes is answered `blocked` ("response too large") and the connection stays up. No chunking in v1: in practice a body of about 45 KB or less fits (base64 adds a third), and larger responses are not supported yet. Main accepted this limit for now; the chunking decision comes before the enable switch. This is a design limit, not a proof of safety.
- `GrantBook.snapshot(now)` (src/simulation/realmode/netPolicy.ts) gives the transport the live grants as a frozen copy. This touches slice-1 code that was already approved; it adds a read method only.
- Renderer adapter `src/bridge/netClient.ts`: fails closed (timeout, close, send failure, malformed or unknown-code reply all become an error code), drops late or duplicate replies, caps pending at 8. It decodes the body as UTF-8 text only: binary bodies are lossy in v1 (the reply carries exact base64, the client's string is not).
- Nothing here switches real mode on: `RadioEngine.setMode('real')` still throws, and there is no test-only seam that bypasses that.

UNVERIFIED: the engine leg of a real-mode request (only simulated `requestAsync` exists; the combined path is slice 7), browser CSP and PNA/LNA behaviour in real browsers (stage c, later), and everything on Windows, macOS and real Electron. Pin check covers the Node major only (minimum patch floor is a documented caveat). Simulated results are never real-device measurements.
