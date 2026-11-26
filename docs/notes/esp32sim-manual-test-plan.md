# esp32sim: manual test plan for a real desktop

Status: nothing below has been run in the packaged Electron app. Automated tests ran in Node, jsdom and headless Chrome 157 on Linux only. Windows, macOS and the real Electron 45.5 runtime are UNVERIFIED until a person runs this plan and records the result in the table at the end.

What is being checked: the optional esp32sim engine runs an ESP32-C3 firmware image in a bundled worker, the worker (and only the worker) may compile WebAssembly, and everything else stays locked down.

## Before you start

1. Build the desktop app from the integration head and note the commit sha shown in About (or `git rev-parse HEAD`).
2. Install the engine add-on the normal way (`npm run esp32sim:fetch`). Confirm `desktop/vendor/esp32sim/install.json` exists and lists commit `b27f72a06f2c162ac75c7ddb5daa16a274abd05a`.
3. Have a compiled ESP32-C3 app image (`.bin`, a blink sketch is enough). Do not use an image from an untrusted source.
4. Open DevTools in the app window (View menu or the usual shortcut) for the Console and Network tabs.

## A. The engine starts and is labelled honestly

| # | Step | Expected |
|---|------|----------|
| A1 | Add an ESP32-C3 board, open its firmware panel, load the `.bin`, press Run. | The badge shows the engine chip "Generic model" (not "Real chip"). Its tip says it is a generic model, not cycle-exact, and has not been checked on a real desktop. |
| A2 | Watch the Network tab while running. | One request for `/assets/esp32simWorker.js` and no other network traffic caused by the engine. |
| A3 | Console, run `performance.getEntriesByType('resource').filter(e => e.name.includes('esp32simWorker'))`. | Exactly one entry, no query string. |
| A4 | The sketch toggles a pin that drives an LED in the circuit. | The LED follows. Timing is approximate, which the badge already says. |

## B. The worker may compile wasm, the page may not

| # | Step | Expected |
|---|------|----------|
| B1 | In the page Console: `new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]))` | Throws a CSP error (page has no `wasm-unsafe-eval`). |
| B2 | In the page Console: `eval('1')` and `new Function('return 1')` | Both throw a CSP error. |
| B3 | Network tab, click `esp32simWorker.js`, read the response headers. | `Content-Security-Policy` contains `script-src 'self' 'wasm-unsafe-eval'` and `connect-src 'none'`. |
| B4 | Click any other response (`index.html`, an `index-*.js`). | Its CSP has no `wasm-unsafe-eval`. |
| B5 | Open `http://127.0.0.1:<port>/assets/esp32simWorker.js?x=1` in a new app window or via the Console `fetch`. (Port is in the page URL.) | Its response CSP is the normal page CSP, not the worker one. |

## C. Forbidden things fail inside the worker

The worker file is bundled and does not run page-supplied code, so these probes use DevTools "Sources > Threads" (select the `esp32sim` worker thread, then its Console).

| # | In the worker Console | Expected |
|---|------------------------|----------|
| C1 | `eval('1')`, `new Function('return 1')` | CSP error. |
| C2 | `fetch('https://example.com')`, `fetch('/index.html')` | Both fail with a CSP `connect-src` error. |
| C3 | `importScripts('https://example.com/x.js')`, `importScripts('/assets/other.js')` | Blocked (not run). |
| C4 | `new Worker('/assets/esp32simWorker.js')` | Blocked (worker-src none). |
| C5 | `new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]))` | Succeeds (this is the one thing the worker may do). |

If the Console for the worker thread is not available in your DevTools, write "not testable" in the result column. Do not guess.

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
