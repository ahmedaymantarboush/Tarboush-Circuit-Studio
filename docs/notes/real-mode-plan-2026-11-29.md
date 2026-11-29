# Real Wi-Fi/BLE mode: implementation plan for Security review (revision 3)

Status: PLAN ONLY. Nothing here is built or enabled, and approving this plan is not activation approval: implementation and its tests need Security's written approval of the exact SHA separately, and every build keeps Real mode locked until then. Revision 3 answers Security's CHANGES verdict on revision 2 (2026-11-29, relayed by Main): the architecture direction (single loopback app+broker process, terminal grants, BLE deferred) is ACCEPTED; the corrections below cover TLS made explicit per connection, the CSP same-origin claim, consent-queue and pre-upgrade bounds, static-asset serving, log redaction, and status references. The owner asked for real Wi-Fi and BLE, not only simulated (Ahmed, WhatsApp 2026-11-29 05:33, relayed by Main).

BLE end-to-end is likely NOT deliverable in v1 and is reported to the owner as unfinished (section 6).

Nothing has been run on Windows, macOS or real Electron. Those stay UNVERIFIED.

## 1. Supported entry point (exactly one deployment for v1)

Security asked for one deployment chosen first, with no CSP widening claim and no unbuilt fallback. The choice:

- **v1 target: one user-started loopback process serves BOTH the app and the broker from the same host and port.** The user runs `npx circuit-studio-bridge`; it binds 127.0.0.1 on an ephemeral port, serves the built web app over plain HTTP on that port, and answers the broker WebSocket on the SAME port. Correction from revision 2 (Security): the page (`http://127.0.0.1:<port>`) and the socket (`ws://127.0.0.1:<port>`) share host and port but DIFFER in scheme, and MDN warns `connect-src 'self'` cannot be assumed to cover the ws upgrade in every browser (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src).
- Consequence: **no CSP change anywhere, kept - but this must be proven before release, not assumed.** The page CSP keeps `connect-src 'self'`; the esp32sim worker CSP stays `connect-src 'none'`; nothing is widened for any origin; the earlier revision's `ws://127.0.0.1` widening stays withdrawn. Because 'self'-covers-ws is browser behaviour, not a given, a SMOKE TEST on the exact supported browsers is a RELEASE BLOCKER for the enable slice: the served production CSP plus the real ws upgrade must connect on current stable Chrome, Edge, Firefox and Safari (the app's supported-browser set). If the smoke test fails on any supported browser, work STOPS for Security review; the CSP is never broadened to make it pass.
- Consequence: **no public-to-loopback path exists in v1.** The hosted web app never gets Real mode in v1; it stays Simulated-only. Chrome Private Network Access / Local Network Access therefore never triggers in v1. If a later version wants the hosted (public-origin) app to reach the loopback broker, PNA preflight behaviour and LNA permission are a RELEASE BLOCKER for that version, to be measured on real Chrome before any approval - this plan does not request it.
- The alternative deployment (desktop-only Real via Electron main-owned IPC) is **not claimed as a fallback**: it does not exist, is untested, and this plan does not assert the Node bridge equals Electron utility-process isolation. If the same-origin web deployment fails review, v1 has no Real mode; desktop Real would be its own later plan with its own review.
- The bridge is a plain Node process running with the user's rights. It is process separation, NOT an OS sandbox, and NOT equivalent to an Electron utility process: a flaw in it can reach what the user can reach. Docs and UI must not call it sandboxed.
- Correction to revision 1: browsers CAN reach Bluetooth (Web Bluetooth, Chromium only); what a page cannot do is open raw TCP/UDP sockets. The broker exists for the socket side only.

## 2. What runs where

- **Bridge process (the only process)**: serves the static app build and the broker socket on one 127.0.0.1 port. Owns: consent prompts in its own terminal, the grant store (memory only), the allowlist, the shared policy engine, DNS validation and peer pinning, TLS, byte/rate budgets, the lease and session lifecycle, and the request log.
- **Renderer (the page the bridge served)**: the radio engine with its mode flag (today it refuses 'real' loudly; unchanged until approval), the async `engine.net.request` / `net-done` hook (already built and simulated), the mode badge and grant UI, and a thin same-origin bridge client. The renderer never opens a network socket to anything but its own origin and never holds a grant; it holds only the per-session capability (section 4).
- **Shared policy engine**: a pure TypeScript module with no I/O (URL canonicalization, IP/address rules, allowlist, grant model, budgets). Implemented as slice 1 (branch p0/net-policy-engine-v1). Status (Security): the first push f39cca92 received CHANGES; the rounds that followed ended in Security's pure-policy APPROVE at e9273e33 (landed on develop as 903b851). That approval covers the policy engine only - it is not transport, consent or activation approval, and nothing in this plan grants implementation approval. The bridge and the tests both drive the engine.

## 3. What the user does

1. Every project and every run starts Simulated. Nothing about a project file, share link or renderer state is ever a grant.
2. The user starts the bridge. It binds 127.0.0.1, picks an ephemeral port, prints the URL and a one-time session token (128-bit, CSPRNG) to its terminal, and serves the app.
3. The user opens the printed URL and picks "Allow real network for this session", then pastes the token. The app opens the same-origin WebSocket and sends the token as the FIRST MESSAGE (not the subprotocol, not the URL - see 4). Revision 1's optional token FILE is dropped: paste-only in v1.
4. The first time firmware code needs an origin, the bridge prompts in its OWN terminal. The prompt shows: the run id and project identity for this session; the canonical scheme+host+port with every field ANSI-escaped (control characters and escape sequences are stripped/backslash-escaped before printing, so a hostile host string cannot draw on the terminal); the methods (GET default; POST/PUT/PATCH/DELETE each a separate line); and the real-world effects sentence from the design (even a GET has effects). The user answers y/n per line. A browser page is never the consent surface.
5. Consent surface hardening (Security's asks, concrete numbers):
   - Pending permission requests are CAPPED at 8 outstanding LOGICAL REQUESTS per connection - counting duplicates, not only unique prompts: 8 requests awaiting consent total, whether they map to one prompt or eight. Beyond that the firmware gets an ordinary `blocked` error, no queue growth. Test: a duplicate-origin flood while one prompt is unanswered still trips the cap.
   - Identical pending lines are DEDUPED: one prompt per (origin, method) per session; a repeat request while its prompt is open waits on the same prompt (and still counts against the outstanding-request cap).
   - The bridge's outbound side is bounded: a per-connection output/backpressure queue with a byte cap (64 KiB); on overflow, notices are coalesced (one notice plus a counter per episode) and requests are refused, never buffered without bound. Retained handlers/closures per pending item are counted in the same budgets as everything else (section 5).
   - Prompts are RATE-LIMITED across projects and runs on this bridge: at most 4 new prompts per minute; excess requests are refused `blocked`, not queued.
   - DEFAULT-DENY: a prompt unanswered for 120 s is denied; if stdin is not a TTY (non-interactive, piped, redirected) the bridge prints that consent is unavailable and every grant request is denied - piped or pre-recorded approval is never accepted; on stdin EOF every pending prompt is denied and no further prompts are made.
   - v1 is CREDENTIAL-FREE: the prompt never asks about credentials and the transport never sends any (section 4). A later credentialed version must use a secure credential route (never terminal/chat) and its own approval.
6. The user can revoke at any time: Ctrl-C the bridge, type `revoke` in its terminal, close the project, or hide the window for 5 minutes. Revocation is enforced bridge-side (section 7); renderer messages are claims, not the mechanism. Revoke aborts every open request immediately and cancels every retained timer.
7. BLE: deferred (section 6). If it returns, the user flow is: explicit Scan click, the browser's own device chooser, per-device per-characteristic grants. Nothing of that is requested now.

## 4. Loopback transport security (specified before transport review)

Security asked for exact headers, auth-header ownership, response decoding, TLS trust-store behaviour, WS frame/message caps and credential acquisition up front. v1 specification:

**Bind and origin checks**
- Bind 127.0.0.1 only. No LAN listen, ever; no option for one in v1.
- Pre-upgrade HTTP is bounded too: at most 8 simultaneous connections that have not completed an upgrade, headers must complete within 5 s and 8 KiB, total pre-auth HTTP request rate capped; a connection that stalls past its deadline is destroyed.
- Every WebSocket upgrade: actual socket peer is loopback; Host header is exactly the bound host:port; Origin is exactly the page origin the bridge itself served (it knows the value because it served it). Null, missing, foreign, or list-valued origins are rejected. Credentialed and wildcard CORS are never emitted; the bridge answers no CORS preflight at all.
- Static routes serve ONLY the fixed built asset list (the app build's exact files, resolved once at startup from a manifest) and a fixed alive string: no filesystem paths from the request ever reach the file server. Tests: path traversal (`..`, encoded `..%2f`, double-encoding), symlink escape, and encoding-bypass attempts all get 404; the token never appears in any asset, alive response, or error page. No state-changing GET exists anywhere: every guarded operation is a JSON command on the authenticated socket.

**Token (the session authority)**
- 128-bit CSPRNG, printed once to the terminal at startup. Never in a URL, never in logs, never in project data, never in browser storage (the renderer keeps it in a closure variable for the session only; no localStorage/IndexedDB/cookie).
- FIRST-MESSAGE authentication (chosen over subprotocol, settling Security's either/or): the upgrade succeeds without a token; the first text frame on a new socket must be the auth message carrying the token. A wrong token, any other first frame, or no frame within 5 s closes the socket.
- Bound unauthenticated surface: at most 4 sockets without a completed auth at any time; upgrade headers capped at 8 KiB; the 5 s auth deadline above.
- Binding: a successful auth binds the token to that exact Origin AND to that ONE connection. A second connection presenting the same token is rejected while the first lives. On authenticated disconnect the session ends: grants are revoked, in-flight requests aborted, timers cancelled - cleanup needs no renderer cooperation.
- Rotation/revocation: `rotate` in the terminal mints a new token and invalidates the old one (the live session is asked to re-auth or dies); `revoke` kills the session outright; bridge restart kills everything (memory-only state).
- DNS rebinding / CSRF: Host check pins the name; Origin check rejects foreign pages; token + first-message + one-connection binding rejects anything past both. Serving the page and the socket from one origin removes the cross-origin case entirely.

**Wire limits (WebSocket)**
- Max frame 64 KiB; max reassembled message 1 MiB; over either, the socket closes. At most 120 messages/s per connection; burst above that closes. Ping/pong liveness 30 s; the session lease (section 7) rides on explicit renew messages, not TCP liveness.
- WebSocket permessage-deflate is DISABLED (no extension negotiation): a compressed-frame decompression bomb against the renderer or bridge is not in v1's threat budget. If a later slice enables it, it needs its own decompression ratio cap and review.

**HTTP requests the bridge makes (exact header ownership)**
- Bridge-owned, firmware can never set: Host, Connection, Content-Length, Transfer-Encoding, TE, Trailer, Upgrade, Expect, Date, Via, Proxy-* (all), Keep-Alive.
- Fixed by the bridge: User-Agent (`circuit-studio-bridge/<version>`), Accept-Encoding (`gzip, deflate, br` - only what the bridge can decode), Accept-Ranges none.
- Firmware-settable allowlist, v1: `accept`, `content-type` (mutate methods only), `cache-control`, `if-none-match`, `if-modified-since`. Everything else the firmware sends is dropped and COUNTED; unknown header VALUES are never written to logs, the terminal or the UI (names only), because a refused header is exactly where a leak would hide.
- NEVER sent in v1: Authorization, Cookie, and any Proxy-Authorization. v1 is credential-free; there is no credential acquisition path at all - no env, no file, no keychain read, no prompt. Credentials return only in a later version via a secure credential route with its own Security approval.

**Response decoding**
- Only the three advertised encodings are accepted; an unexpected Content-Encoding fails the request (`blocked`-class error to firmware, logged bridge-side).
- Decoding is streamed with a hard cap: 1 MiB decoded AND 1 MiB on the wire, whichever trips first; decode stops and the request aborts on either. A decoded:wire ratio above 32:1 before the byte cap also aborts (decompression-bomb cut). Counted bytes include IPC copies, per the budget rule in 5.

**TLS (explicit per connection; bundled roots ACCEPTED by Security for credential-free v1)**
- Every outbound connection is created with an explicit, pinned configuration - never library defaults left to chance: `ca: tls.rootCertificates` captured into a dedicated `tls.SecureContext` used only by the bridge (the bundled Mozilla roots, frozen at startup), `rejectUnauthorized: true`, `minVersion: 'TLSv1.2'`, and the certificate identity checked against the ORIGINAL allowlisted host (SNI carries it; the pinned peer supplies only the socket). No custom `checkServerIdentity` that returns success, no env-proxy agent, no ambient client certificates or keys.
- The bridge pins a specific patched Node version (engines field plus a startup check that refuses to run on anything else); the bundled roots are a RELEASE SNAPSHOT, so root updates ship by bridge release - the runtime-update responsibility is explicit, not delegated to the OS. (This also means a user's own enterprise CAs are NOT honoured in v1 - accepted consequence of the bundled-roots decision.)
- Environment-proof test (a slice-3 deliverable, a REQUIREMENT not a verified claim): launch the bridge child with `NODE_EXTRA_CA_CERTS` pointing at an attacker CA, system-CA flags (`--use-system-ca` where present), and `NODE_TLS_REJECT_UNAUTHORIZED=0` in its environment; the test asserts none of these add trust or disable verification - a server presenting the attacker CA's certificate still fails. Sources: nodejs.org/api/tls.html, nodejs.org/api/cli.html.

## 5. Network policy (carried from the approved design, credential-free adjustment)

The bridge enforces design sections 4.2-4.6 and 4.8 via the shared policy engine (slice 1, pushed). Points restated for this review, with the credential-free v1 adjustment:

- v1 protocol scope: public-internet HTTPS only. No MQTT, no WSS, no LAN, no metadata endpoints, no raw TCP/UDP, no listeners, no inbound, no mDNS, no AP mode, no ESP-NOW.
- Allowlist: scheme+host+port, no wildcards; empty list means nothing is reachable. GET by default; each mutating method is a separate grant line per origin.
- URL rules: no userinfo, no ambiguous IP syntax (decimal, octal, hex, short forms, trailing dots), canonicalize once.
- DNS: validate the whole answer set; one bad address fails the lookup; deny every non-global and special-use class including IPv4-mapped, 6to4, NAT64 and other embedded forms, CGNAT, link-local (cloud metadata), and zone ids. Pin the connected peer; keep the original host for SNI and the certificate check; re-resolve and re-validate on every reconnect; follow at most 3 redirects manually with full re-validation per hop; a redirect never upgrades a method past its grant. (The design's credentialed-redirect rule is moot in v1: no request carries credentials.)
- TLS: per section 4.
- No ambient authority: no proxy env, no PAC, no OS cookie jar, no OS client certificates; the bridge builds a fixed header set plus the firmware allowlist in section 4.
- Budgets (design 4.5 numbers, implemented in slice 1): 4 active requests globally, 2 per board, 60/min per project with burst 10; body 256 KiB; response 1 MiB wire and decoded; URL 2 KiB; headers 16 KiB each way; 10 s wall per request including redirects. Budgets count IPC copies, decoded bytes, retained abort timers and error notices. Aborts cancel timers outright (no retained closures: the radio slice's flood lesson). Overload reporting is coalesced: one notice plus a counter per episode.
- Fail closed: any block, error, timeout, network loss, bridge restart or revoke is an ordinary Wi-Fi/socket error to the firmware (`blocked | timeout | tls | dns | no-network | revoked`, the existing NetErrorCode map), a Real-blocked/error badge in the UI, and never a simulated response. Failed mutations are never auto-replayed. Run-local counters cannot reset the per-project budget.
- Secrets: "credential-free" means no ambient credentials, no Authorization/Cookie/userinfo anywhere on the wire - it does NOT mean secret DETECTION in bodies or paths: firmware can put anything in a body, and scanning for secrets is out of scope. What v1 does instead: the bridge never reads project files, env vars, tokens or safeStorage; there are no grant credentials at all; logs and the terminal redact query strings and never print unknown header VALUES (extend desktop/redact.cjs accordingly); request/response bodies are never stored; the UI request list shows time, origin, method, status, bytes only. Redaction tests (a slice-4 deliverable, a REQUIREMENT not a verified claim): seed known secret strings into refused headers, error text and query strings, then assert none reach the terminal, the log file or the UI.

## 6. BLE: explicitly DEFERRED (owner-visible: unfinished)

Security's verdict: as planned, BLE connects no usable app-side circuit input, so it needs either a first useful device-to-circuit read/write path with exact characteristic operation grants and numeric budgets before approval, or an explicit deferral. **This plan defers BLE.** Honest statement for the owner: real BLE is unfinished and is not part of v1; it returns only when the device-to-circuit path below is specified and approved.

What deferral means concretely:
- No BLE code is requested or built in this plan. The BLE ledger row (mcu-ble-host-adapter-design-only) stays open.
- Before any BLE approval, a later plan must define: the first useful device-to-circuit path (which circuit input a real peripheral feeds, e.g. a real sensor characteristic driving an analog input node), the exact per-characteristic operation grants (read/write/notify per characteristic UUID, writes as a separately disclosed scope) with numeric budgets (connection count, notification rate, attribute byte caps, retry counts), and the wrapper gate that enforces the per-characteristic/write scope on every GATT call.
- Electron needs its own chooser handler (`select-bluetooth-device`) for any desktop BLE; recorded here so it is not lost.
- Browser reality (checked 2026-11-29, unchanged): Web Bluetooth is Chromium-only (Chrome 56+/Edge/Opera/Samsung Internet; caniuse.com/web-bluetooth; MDN: experimental, not Baseline); Safari and Firefox have none; Chrome on iOS is WebKit. Revision 1's over-broad claim that browsers cannot reach Bluetooth is corrected in section 1.
- Firmware honesty stands: NimBLE/Bluedroid central and advertiser APIs keep refusing loudly; the simulated BLE badge stays accurate.

## 7. Lifecycle (bridge-enforced; renderer messages are claims)

Security's point: hidden/project-close/Stop come from the renderer and cannot be trusted. The enforcement lives in the bridge:

- **Renewable lease**: the authenticated session holds a lease that must be renewed by an explicit message every 30 s. If no renewal arrives within 90 s (hidden tab throttles timers; dead page sends nothing), the bridge revokes the session on its own: grants cleared, in-flight requests aborted, timers cancelled, socket closed. No renderer cooperation needed.
- **Max grant lifetime**: 8 h absolute per bridge run regardless of renewals; after it, the session dies and re-consent is required.
- **Authenticated-disconnect cleanup**: socket close = session end (section 4): abort all, revoke all, cancel all timers.
- **Renderer signals are hints only**: project-close / Stop / hidden messages trigger the same cleanup EARLY; if they never arrive, the lease and disconnect rules above still fire. The 5-minute hidden auto-revoke stays (implemented in slice 1's GrantRegistry) as a renderer hint with the lease as the backstop. Honest bound wording (Security): the 90 s lease and 8 h maximum are ENFORCED UPPER BOUNDS on the bridge side, not proof that a hidden or compromised renderer stopped renewing earlier - the bounds cap the damage window, they do not observe renderer intent.
- **Firmware timeout / board stop**: when firmware's own timeout fires or the board stops, the renderer sends a cancel; the bridge cancels the transport (socket destroyed, timers cancelled) and SUPPRESSES late delivery: a response arriving after cancel is discarded bridge-side and never reaches the firmware or the event log.
- **Timestamps**: `net-done` carries the existing virtual `tMs` AND a separate `tRealMs` (real elapsed wall time). The radio engine clock stays virtual; docs and the mode badge tooltip keep saying that firmware `millis()` sees virtual time and a slow real response can outlive a firmware timeout. A real session is never deterministic and never replayable.

## 8. Honesty: which firmware APIs reach real

| Firmware API | v1 (Wi-Fi) | BLE |
|---|---|---|
| HTTPClient GET/HEAD to allowlisted https origins | Real via bridge; everything else Real-blocked | - |
| HTTPClient mutating methods | Real only with the separate per-origin mutate grant | - |
| Any credentialed request | Refused loudly in v1 (credential-free) | - |
| WiFiClient raw sockets, UDP, servers, mDNS | Refused loudly (`blocked`), documented as out of scope | - |
| MQTT | Not in v1 (refused `blocked`, documented) | - |
| NimBLE/Bluedroid central APIs | - | Refused loudly; BLE deferred (section 6) |
| NimBLE/Bluedroid advertiser APIs | - | Refused loudly; host adapters cannot advertise as the ESP32 |

A successful consent prompt is not proof the firmware wiring works; only the end-to-end firmware-to-response test is.

## 9. Slices and test plan (tests first, per design section 6)

1. **Shared policy engine** (pure TS, no I/O): DONE and APPROVED - Security pure-policy APPROVE at e9273e33, landed on develop as 903b851. Mutation-checked, gates green on the pushed sha. The approval covers the policy engine alone.
2. **Bridge skeleton + same-origin serving + IPC**: loopback bind, static app serving from the fixed manifest (traversal/symlink/encoding-bypass tests, token never in any asset or response), Host/Origin checks (positive and negative for each), first-message token auth, one-connection binding, pre-upgrade bounds (connection count, header size/time, stall destroy), unauthenticated-socket/auth-deadline bounds, WS frame/message/rate caps, permessage-deflate never negotiated, malformed-message fuzz, no state-changing GET, token rotation/revoke/disconnect cleanup, lease expiry without renderer cooperation. RELEASE BLOCKER smoke test on current stable Chrome, Edge, Firefox, Safari: production CSP + real ws upgrade connects; failure stops work for Security review, never a CSP broadening. Injected fake transport; no real outbound socket.
3. **Real transport**: pinned-peer HTTPS with the section-4 TLS behaviour (explicit per-connection config, bundled-roots SecureContext, no custom checkServerIdentity, no env proxy/agent, pinned patched Node with startup refusal), the environment-proof child test (NODE_EXTRA_CA_CERTS / system-CA flags / NODE_TLS_REJECT_UNAUTHORIZED=0 must not add trust or disable verification), manual redirect chain, reconnect re-validation, decode caps (bytes + ratio), abort/revoke/timer-cancel floods, late-delivery suppression, tRealMs stamping. Tests drive a controllable resolver and a local TLS server through injected seams (policy denies private addresses, so fixtures inject at the seam, never by weakening the engine).
4. **Consent and grants**: terminal prompt flow with caps/dedupe/rate-limit/timeout-deny/TTY-only/EOF rules, outstanding-requests-per-connection cap counting duplicates (duplicate-origin flood while one prompt is unanswered), bounded output/backpressure queue with byte cap and overflow coalescing, ANSI-escaped prompt fields, run/project identity shown, grant binding to session/project/board/run, lease + 8 h max lifetime + disconnect revocation, GET-only default, mutate lines, grant-from-renderer ignored, log-redaction tests (seeded secrets in refused headers/errors/queries reach no log, terminal or UI).
5. **Firmware wiring**: the async net hook answers HTTPClient through the radio engine; end-to-end firmware -> broker -> fake transport -> response; fail-closed cases (a) network loss, (b) revoke, (c) bridge restart, (d) firmware timeout with late real response (suppressed), each proving no request leaves, firmware gets an error, UI shows Real-blocked/error, and no simulated data is returned; plus the start-up test (no bridge or no grant -> run starts Simulated and says so).
6. **BLE**: REMOVED from this plan (deferred, section 6).
7. **Enable switch**: the mode flag keeps refusing 'real' and the build ships no bridge client until Security's written approval of the exact implementation SHA. Approval flips one constant plus its tests.

Every slice is its own branch, gates green on the pushed sha, reported with the sha.

## 10. What cannot be verified on Linux headless

- Windows and macOS anything; real Electron. All stay UNVERIFIED until a person runs them, with the usual manual result table.
- The bridge's terminal consent UX on a real desktop (TTY detection, prompt rendering, escaping) - the logic is testable headless with a pty, the human side is not.
- Chrome Private Network Access / Local Network Access: not exercised by v1 (no public-to-loopback path exists); if a future hosted-page version is proposed, PNA/LNA behaviour on real Chrome is a RELEASE BLOCKER for that version and must be measured before approval.
- BLE chooser, permission flow, adapter behaviour, real devices: deferred with BLE itself (section 6).
- Real captive networks, enterprise CA environments (not honoured in v1, section 4), and OS trust-store differences.
- The supported-browser CSP + ws-upgrade smoke test (section 1) runs on real browsers and is a RELEASE BLOCKER; Linux headless CI can approximate it for Chrome/Edge/Firefox but Safari needs a real machine.
- The patched-Node pin (section 4) is checked at startup; vulnerability churn on Node itself is an ongoing release duty, not something one test closes.

## 11. What can go wrong (top items; full threat list lives with the implementation)

- Token leak: the token is the session authority; any local process holding it can bind the one allowed connection and use granted scope. Mitigated by: paste-only (no file), terminal-only grant minting, one-connection binding, lease + disconnect revocation, `rotate`/`revoke`, allowlist-capped blast radius. Not mitigated: a malicious local process with user-level rights is outside this threat model (same as the approved design's process-separation statement).
- A hostile page on the same machine probes the bridge: rejected by Host and Origin checks, then first-message token auth, then one-connection binding; the unauthenticated surface is byte-, count- and time-capped.
- Consent fatigue: a user trained to type y. Mitigated by per-origin lines, per-method mutate lines, prompt rate-limiting that prefers refusal over queueing, and timeout-deny; not fully solvable.
- Bridge distribution: v1 runs from source (the repo) or a versioned npm package; binary signing is out of scope for v1 and flagged.
- Simulated data masquerading as real: prevented structurally (no simulated response can be produced on the Real path) and by the accuracy labels (simulated is never a real-device measurement).
