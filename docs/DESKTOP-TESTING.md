# Desktop (Electron) app: what is tested and what is not

| System | Status | Evidence |
|---|---|---|
| Linux | Tested in part | Electron 33 started under xvfb with the hardened main process (PR #12 branch). The page loaded from the loopback server and the service worker registered. Limits: run with `--no-sandbox` for the OS sandbox (container), no click-through of features, no check of CSP violations in the renderer console. |
| Windows | UNVERIFIED | Never run on Windows by us. No Windows machine or CI is available. The `dist:win` build and the installer have not been produced or opened. |
| macOS | UNVERIFIED | Never run on macOS by us. Owner uses a Mac and will try it himself. `dist:mac` and the signed/unsigned app behaviour (Gatekeeper) are not checked. |

Do not claim Windows or macOS support anywhere until a person has run the checklist below on that system and noted the result with date and OS version in this table.

## How to run it (both systems)

1. `git clone`, `git checkout <branch>`, `npm ci`, `npm run build:web`.
2. `npm run desktop` (builds the web app, installs Electron, opens the window).
3. For an installer: `npm run dist:win` (on Windows) or `npm run dist:mac` (on a Mac). Installers are produced in `release/`.

## Windows manual test checklist

- [ ] `npm run desktop` opens a window, title shows "Tarboush Circuit Studio".
- [ ] The editor loads without a white screen; open the dev tools (Ctrl+Shift+I) and note any red errors, especially "Refused to load" (CSP).
- [ ] Place a part (for example an LED and a resistor) and wire it; undo and redo work.
- [ ] Start the simulation with an example circuit; the LED reacts.
- [ ] Load an Arduino example, build it, run it; serial monitor shows output.
- [ ] Open a datasheet link: an https link opens in the normal browser; an http link does nothing.
- [ ] Camera preview part asks for camera permission once and works (if a camera is present).
- [ ] Save a project, close the app, reopen: the project is still there.
- [ ] Window can be resized, maximised and moved to a second screen (if present) without layout breakage.
- [ ] `npm run dist:win` finishes; the installer installs, the app starts from the Start menu, and uninstalls cleanly.
- [ ] Windows Defender / SmartScreen: note the warnings shown (unsigned app is expected to warn).
- [ ] Note Windows version, CPU architecture, and whether the ESP32-S3 (esp32sim) spike runs (see `spikes/esp32sim/README.md`).

## macOS manual test checklist

- [ ] `npm run desktop` opens a window, title shows "Tarboush Circuit Studio".
- [ ] The editor loads; open the dev tools (Cmd+Option+I) and note red errors, especially "Refused to load" (CSP).
- [ ] Place a part, wire it; undo (Cmd+Z) and redo (Shift+Cmd+Z) work.
- [ ] Start the simulation with an example circuit.
- [ ] Load an Arduino example, build and run it; the serial monitor shows output.
- [ ] https links open in the browser; http links do nothing.
- [ ] Camera preview asks for permission through the macOS prompt and shows the video.
- [ ] Save, quit (Cmd+Q), reopen: the project is still there.
- [ ] `npm run dist:mac` finishes; the app opens; note the Gatekeeper message for an unsigned app.
- [ ] Note macOS version, Intel or Apple Silicon, and whether the esp32sim spike runs on macOS (see `spikes/esp32sim/README.md`).

## Recording a result

Copy the table row, write the date, OS version, the commit sha you tested and "pass" or the list of failures. Only then change UNVERIFIED to the observed result.

## Host media permission harness

`scripts/electron-media-harness.cjs` runs the camera permission handlers in a real Electron with fake media devices.
It needs a display, so on a headless Linux box run it under xvfb:

    xvfb-run -a npx electron scripts/electron-media-harness.cjs --no-sandbox

It exits 0 when all cases pass. It is not part of `npm run gate` (Electron is not a repo dependency).

Recorded result (Electron 45.6.0, re-run 2026-12-03; Chromium fake devices, Linux under xvfb, `--no-sandbox`):

    PASS  no consent: video denied
    PASS  video consent: audio denied
    PASS  video consent: audio+video denied
    PASS  video consent: video allowed once
    PASS  single use: second video denied
    PASS  audio consent: video denied (video entry gone, audio is not video)
    PASS  audio consent: audio+video denied
    PASS  audio consent: audio allowed once
    PASS  single use: second audio denied
    HARNESS PASSED

Not covered: the macOS and Windows OS permission prompts, and a request whose mediaType is `unknown` (not seen in a
fake-camera run; the handlers deny it).

## Electron fuses (packed build)

`desktop/afterPack.cjs` flips the fuses in `desktop/fuses.cjs`, reads the wire state back and fails the build on any difference, and only then runs the macOS ad-hoc signature (`adhocSign.cjs`). Flipping rewrites the binary, so it has to come first.

Check a packed build yourself: `cd desktop && npx electron-builder --linux dir`, then `node scripts/check-fuses.mjs release/desktop/linux-unpacked/<executable>` (fails on any difference). `node scripts/dist.mjs <mac|win|linux>` runs check-fuses on the finished unpacked output of each target and fails the release build on any difference. `DESKTOP_PACKED_BIN=<executable> npm run desktop:smoke` runs the headless smoke test on the packed binary.

Recorded result (Linux, xvfb, `--no-sandbox`, re-run on Electron 45.6.0 after the pin merge; electronFuses.test.ts 5/5 and check-fuses ok on the packed binary): all 9 fuses match the table, the packed app loads from the loopback server, service worker registers, CSP headers present. With `resources/server` removed the loopback server fails and the `file://` fallback still loads the page with `GrantFileProtocolExtraPrivileges` off (page loaded; no deeper click-through).

Not verified: a packed macOS or Windows build. `EnableEmbeddedAsarIntegrityValidation` is on in the wire, but electron-builder 25.1.8 writes asar integrity digests only for macOS and Windows builds, so on Linux the fuse is set and does nothing; whether a packed macOS or Windows app starts and passes the integrity check is UNVERIFIED until a person runs it.
