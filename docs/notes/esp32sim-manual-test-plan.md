# esp32sim: manual test plan for a real desktop

Status: nothing below has been run in the packaged Electron app. Automated tests ran in Node, jsdom and headless Chrome 157 on Linux only. Windows, macOS and the real Electron 45.5 runtime are UNVERIFIED until a person runs this plan and records the result in the table at the end.

What is being checked: the optional esp32sim engine runs an ESP32-C3 firmware image in a bundled worker, the worker (and only the worker) may compile WebAssembly, and everything else stays locked down.

## Before you start

1. Build the desktop app from the integration head and note the commit sha shown in About (or `git rev-parse HEAD`).
2. Install the engine add-on the normal way (`npm run esp32sim:fetch`). Confirm `desktop/vendor/esp32sim/install.json` exists and lists commit `b27f72a06f2c162ac75c7ddb5daa16a274abd05a`.
3. Have a compiled ESP32-C3 app image (`.bin`, a blink sketch is enough). Do not use an image from an untrusted source.
4. Open DevTools in the app window (View menu or the usual shortcut) for the Network tab. Do not use the Console to test CSP (see B).

## A. The engine starts and is labelled honestly

| # | Step | Expected |
|---|------|----------|
| A1 | Add an ESP32-C3 board, open its firmware panel, load the `.bin`, press Run. | The badge shows the engine chip "Generic model" (not "Real chip"). Its tip says it is a generic model, not cycle-exact, and has not been checked on a real desktop. |
| A2 | Watch the Network tab while running. | One request for `/assets/esp32simWorker.js` and no other network traffic caused by the engine. |
| A3 | Page Console (a read-only query, not a CSP test), run `performance.getEntriesByType('resource').filter(e => e.name.includes('esp32simWorker'))`. | Exactly one entry, no query string. |
| A4 | The sketch toggles a pin that drives an LED in the circuit. | The LED follows. Timing is approximate, which the badge already says. |

## B. Page and worker restrictions, checked with the probe fixture

Why a fixture: DevTools Console `eval` and `new Function` are not a valid CSP test, because the Console's evaluate call allows unsafe eval even when the page policy forbids it. So the probes run as ordinary scripts under the real response headers.

The fixture is `scripts/csp-probe/`. It is a test fixture only: it lives outside `desktop/`, so it is not in the desktop package `files` list and not in the vite build, and the production worker accepts no code messages. It serves a probe page and a probe worker with the app's own `securityHeadersFor` from `desktop/security.cjs`. The probe worker is a module worker served at `/assets/esp32simWorker.js`, so it gets the real worker CSP. A second local server ("denied endpoint") counts requests, so a leak is visible as a count above 0.

What has run: `src/__tests__/esp32simCspProbe.test.ts` ran it in headless Chrome 157 on Linux. It passed, including controls (a same-origin page fetch and a tiny wasm module in the worker succeed, so a "blocked" result is not a broken probe). It has NOT run in Electron.

Run it on a real desktop (macOS or Windows), from the repo root after `npm install` and `npm run esp32sim:fetch`:

`cd desktop && npx electron ../scripts/csp-probe/electron-main.cjs`

It prints one `CSP_PROBE_RESULT {...}` line. `electron-main.cjs` itself is untested, because no Electron was available where it was written. If it fails to start, write "not testable". Do not guess.

| # | Probe key in the printed result | Expected |
|---|---------------------------------|----------|
| B1 | `page.wasm_compile`, `page.eval`, `page.new_function` | All start with `blocked`. `violations` has `script-src` entries from the page. |
| B2 | `page.control_fetch_same_origin` and `worker.results.control_wasm_tiny` | Both `allowed` (controls). |
| B3 | `worker.results.engine_compile_instantiate` | `allowed`: the real engine file compiles and instantiates in the worker. |
| B4 | `worker.results.eval`, `worker.results.new_function` | Both `blocked`. |
| B5 | `deniedHits` | `0`. Nothing reached the denied endpoint. |

B6, response headers (do this in the real app, not the fixture): in the app window, run a same-origin `fetch('/assets/esp32simWorker.js').then(r => r.headers.get('content-security-policy'))` and the same for `/index.html`. Expected: the worker file's policy has `script-src 'self' 'wasm-unsafe-eval'` and `connect-src 'none'`. The `/index.html` policy has no `wasm-unsafe-eval`. A fetch only reads headers, so it needs no new window.

## C. Forbidden things fail inside the worker

These are the `worker.results` keys from the same run. Each probe is awaited and the result is recorded, with `securitypolicyviolation` events. A CSP violation and a plain network failure look alike (`TypeError`), so check `worker.violations` for the matching directive.

| # | Probe key | Expected |
|---|-----------|----------|
| C1 | `fetch_same_origin`, `fetch_external` | Both `rejected`. `violations` has `connect-src` entries for both URLs. |
| C2 | `xhr_external`, `websocket` | Both `rejected`. `violations` has a `connect-src` entry for each (the `ws:` one for the WebSocket). |
| C3 | `nested_worker` | `rejected`. `violations` has a `worker-src` entry. |
| C4 | `import_scripts_module_worker_api` | `blocked:TypeError`. This is an API restriction: `importScripts` always throws TypeError in a module worker, whatever the CSP says. It does not show that same-origin script imports are forbidden (`script-src 'self'` allows them). |

Result seen in headless Chrome 157 on Linux (not Electron): every key above came out as expected, with violation entries for `connect-src` (3 fetch/XHR, 1 WebSocket), `worker-src`, and the page's `script-src`, and `deniedHits` 0.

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

- Touch gestures, Windows and Linux desktops, other chips, Wi-Fi, Bluetooth, and timing accuracy against real hardware are not part of this plan.
- The wasm module declares no memory maximum, so there is no memory cap on the engine. The plan does not test one and none is claimed.

## Record the result

| Date | Person | OS and version | App commit | Electron version shown | Sections passed | Sections failed or not testable | Notes |
|------|--------|----------------|------------|------------------------|-----------------|----------------------------------|-------|
|      |        |                |            |                        |                 |                                  |       |

Until a row exists for an OS, that OS is unverified and must be described that way.
