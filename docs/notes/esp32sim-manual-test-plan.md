# esp32sim: manual test plan for a real desktop

Status: nothing below has been run in the packaged Electron app. Automated tests ran in Node, jsdom and headless Chrome 157 on Linux only. Windows, macOS and the real Electron 45.5 runtime are UNVERIFIED until a person runs this plan and records the result in the table at the end.

What is being checked: the optional esp32sim engine runs an ESP32-C3 firmware image in a bundled worker, the worker (and only the worker) may compile WebAssembly, and everything else stays locked down.

## Before you start

1. Build the desktop app from the integration head and note the commit sha shown in About (or `git rev-parse HEAD`).
2. Install the engine add-on with `npm run esp32sim:fetch`. This BUILDS the engine from source: it needs `git`, `cargo` with the `wasm32-unknown-unknown` target (install with rustup), and `sh`, and it downloads the ESP32 ROM files over the network. There is no prebuilt route today. If you cannot install Rust, write "not testable" for the whole plan. Confirm `desktop/vendor/esp32sim/install.json` exists and lists commit `b27f72a06f2c162ac75c7ddb5daa16a274abd05a`.
3. Have a compiled ESP32-C3 app image (`.bin`, a blink sketch is enough). Do not use an image from an untrusted source.
4. Open DevTools in the app window (View menu or the usual shortcut) for the Network tab. Do not use the Console to test CSP (see B).

## A. The engine starts and is labelled honestly

| # | Step | Expected |
|---|------|----------|
| A1 | Add an ESP32-C3 board, open its firmware panel, load the `.bin`, press Run. | The badge shows the engine chip "Generic model" (not "Real chip"). Its tip says it is a generic model, not cycle-exact, and has not been checked on a real desktop. |
| A2 | Watch the Network tab while running. | One request for `/assets/esp32simWorker.js` and no other network traffic caused by the engine. |
| A3 | Page Console (a read-only query, not a CSP test), run `performance.getEntriesByType('resource').filter(e => e.name.includes('esp32simWorker'))`. | Exactly one entry, no query string. |
| A4 | The sketch toggles a pin that drives an LED in the circuit. | The LED follows. Timing is approximate, which the badge already says. |

## B. Page and worker restrictions: one command, PASS or FAIL lines

Why a fixture: DevTools Console `eval` and `new Function` are not a valid CSP test, because the Console's evaluate call allows unsafe eval even when the page policy forbids it. So the probes run as ordinary scripts under the real response headers.

The fixture is `scripts/csp-probe/`. It is a test fixture only: it lives outside `desktop/`, so it is not in the desktop package `files` list and not in the vite build, and the production worker accepts no code messages. It serves two probe pages with the app's own `securityHeadersFor` from `desktop/security.cjs`:

- the RESTRICTED run: the probe module worker is served at `/assets/esp32simWorker.js`, so it gets the real worker CSP;
- the CONTROL run: the same page and worker with no security headers, to show every API works when allowed.

Each probe ends as `allowed`, `blocked` or `inconclusive`. `blocked` needs all of: the API failed with the expected error type, a `securitypolicyviolation` event matching that exact attempt (the URL for fetch, XHR and WebSocket, `worker-src` for the nested worker, `eval` or `wasm-eval` for the code probes), and a counter of 0 on a dedicated counted endpoint (a same-origin `/restricted/counted` path, and a local "denied endpoint" that counts plain requests and WebSocket upgrades). A timeout, a ReferenceError or any other unexpected failure is `inconclusive` and shows as FAIL. A failure is never attributed to CSP without its matching violation event.

Run it on the real desktop (macOS or Windows), from the repo root after step 2 above:

`cd desktop && npx electron ../scripts/csp-probe/electron-main.cjs`

It prints 30 lines, each starting `PASS` or `FAIL`, then one `RAW` line. All 30 must say PASS. Copy the whole output into the result table notes. `electron-main.cjs` itself is UNTESTED: no Electron was run where it was written. If it does not start, write "not testable". Do not guess.

What the 30 lines cover: page wasm, eval and Function blocked, with the same three allowed in the control page; the worker compiles and instantiates the real engine file; worker eval and Function blocked; worker same-origin fetch, external fetch, XHR, WebSocket and nested worker each blocked, and each allowed in the control worker; `importScripts` throws TypeError in a module worker (an API restriction of module workers, reported separately, not a CSP result and not a claim that same-origin script imports are forbidden); the counted endpoints saw 0 requests in the restricted run (including 0 WebSocket upgrades) and at least 1 each in the control run.

What has run, and what has not: `src/__tests__/esp32simCspProbe.test.ts` runs the same fixture in headless Chrome 157 on Linux and passed all 30 lines with the real engine file. QA reproduced the probe with a stand-in wasm file (no Rust toolchain there), so QA's run does not show the real engine compiling. Nothing has run in Electron.

B6, response headers (do this in the real app, not the fixture): in the app window, run a same-origin `fetch('/assets/esp32simWorker.js').then(r => r.headers.get('content-security-policy'))` and the same for `/index.html`. Expected: the worker file's policy has `script-src 'self' 'wasm-unsafe-eval'` and `connect-src 'none'`. The `/index.html` policy has no `wasm-unsafe-eval`. A fetch only reads headers, so it needs no new window.

## C. What the probe lines mean (read with B, no extra steps)

| Line starts with | Meaning if it says FAIL |
|------------------|--------------------------|
| `page ...` | The page can compile wasm or use eval, or the probe was inconclusive. |
| `worker compiles and instantiates` | The worker cannot run the real engine. The engine is unusable. |
| `worker eval`, `worker new_function` | The worker can run eval, or inconclusive. |
| `worker fetch_*`, `xhr_external`, `websocket`, `nested_worker` | The worker may reach the network or start workers, or inconclusive. |
| `control ...` | The probe itself is broken, so the blocked lines prove nothing. Do not trust that run. |
| `nothing reached the endpoint ...` | Something got through to a counted endpoint. Treat as a security failure and report it. |

## D. Bad or hostile input does not freeze the app

| # | Step | Expected |
|---|------|----------|
| D1 | Load a file renamed to `.bin` that is not an ESP-IDF image (any text file). Run. | A notice says the image was refused; the board runs on the limited built-in executor; badge changes to "Limited built-in executor". UI stays responsive. |
| D2 | Load an image built for another chip (an ESP32-S3 `.bin`). Run. | Same refusal and fallback; the reason mentions the chip id. |
| D3 | Load a firmware with an infinite loop that never yields (`while(1){}` with no delay). | The simulation keeps running or is slow, the UI does not freeze. If the worker stops answering for 2 seconds it is terminated and the board falls back with a notice. |
| D4 | Add five ESP32-C3 boards with images and run all. | Four run on esp32sim, the fifth falls back with a notice. Removing one board frees a slot for the next run. |
| D5 | Stop and restart a board 20 times quickly. | No leftover workers in DevTools "Sources > Threads"; no errors. |

## E. Safe failure when the engine is missing

| # | Step | Expected |
|---|------|----------|
| E1 | Rename `desktop/vendor/esp32sim` (or remove `esp32sim.wasm`), restart the app, run the same image. | No crash. Badge shows "Limited built-in executor". |
| E2 | Restore the folder, then corrupt one byte of `esp32sim.wasm`, restart. | The app refuses the engine (hash check) and runs on the built-in executor. |

## Not covered here (say so if asked)

- Touch gestures, Linux desktop (it ran only in headless Chrome, not as an app), other chips, Wi-Fi, Bluetooth, and timing accuracy against real hardware are not part of this plan.
- The wasm module declares no memory maximum, so there is no memory cap on the engine. The plan does not test one and none is claimed.

## Arabic summary for the UI-only steps (A, D, E)

أ (التشغيل): ضيف بورد ESP32-C3، حمّل ملف .bin، اضغط Run. الشارة لازم تقول "Generic model" مش "Real chip". الـ LED يتبع الـ pin، والتوقيت تقريبي.
د (ملفات وحشة): ملف نصي بامتداد .bin، أو ملف لشريحة تانية (ESP32-S3): لازم يترفض، والبورد يكمل بالمنفّذ المحدود، والواجهة متهنجش. شغّل 5 بوردات: 4 بس على esp32sim والخامس يرجع للمنفّذ المحدود. اعمل Stop وRun 20 مرة بسرعة: مفيش workers فاضلة ولا أخطاء.
هـ (لو الإضافة ناقصة): غيّر اسم مجلد desktop/vendor/esp32sim وشغّل: مفيش crash والشارة تقول "Limited built-in executor". رجّعه وبوّظ بايت واحد في esp32sim.wasm: التطبيق يرفضه ويكمل بالمنفّذ المحدود.
أي حاجة مش واضحة اكتب "مش قادر أجرّب" ومتخمّنش.

## Record the result

| Date | Person | OS and version | App commit | Electron version shown | Sections passed | Sections failed or not testable | Notes |
|------|--------|----------------|------------|------------------------|-----------------|----------------------------------|-------|
|      |        |                |            |                        |                 |                                  |       |

Until a row exists for an OS, that OS is unverified and must be described that way.
