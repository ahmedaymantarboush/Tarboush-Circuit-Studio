# Host peripherals as simulated peripherals (design note, step 1)

Status: DESIGN ONLY. No code changes. Implementation phases start after approval.
Base: integration/phase0 at bbec8bd.

Goal: a simulated component can use the real device peripheral that matches it (camera, microphone, speaker),
but only inside the limits of the real component, and never without the user's explicit, visible consent.

## 1. Sources I actually opened (2026-11-26)

- MDN getUserMedia: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- MDN enumerateDevices: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices
- MDN selectAudioOutput: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/selectAudioOutput
- MDN HTMLMediaElement.setSinkId: https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/setSinkId
- MDN AudioWorklet (page opened; only its short overview was read): https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet
- Electron security checklist: https://www.electronjs.org/docs/latest/tutorial/security
- Electron session API (permission handlers, serial/USB/HID selection events): https://www.electronjs.org/docs/latest/api/session
- OV2640 preliminary datasheet (first ~50 KB read): https://www.uctronics.com/download/OV2640_DS.pdf
- INMP441 datasheet (read): https://product.tdk.com/system/files/dam/doc/product/sw_piezo/mic/mems-mic/data_sheet/inmp441.pdf
- MAX98357A datasheet (first ~50 KB read): https://www.analog.com/media/en/technical-documentation/data-sheets/MAX98357A-MAX98357B.pdf

Opened in the follow-up pass (section 9):
- W3C Media Capture and Streams (first ~50 KB): https://www.w3.org/TR/mediacapture-streams/
- MDN MediaTrackSettings: https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackSettings
- MDN applyConstraints: https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/applyConstraints
- esp32-camera sensor.h: https://raw.githubusercontent.com/espressif/esp32-camera/master/driver/include/sensor.h
- esp32-camera esp_camera.h: https://raw.githubusercontent.com/espressif/esp32-camera/master/driver/include/esp_camera.h
- Repo files read: desktop/security.cjs, desktop/main.cjs, desktop/package.json, scripts/build-apps.mjs

NOT opened: Web Audio API spec pages (beyond AudioWorklet), Web Bluetooth/Serial/USB MDN pages, the ESP32-S3 TRM,
Chromium or Electron source. Anything about them is marked UNVERIFIED.

## 2. Host APIs

| Need | API | What the docs I read say |
|---|---|---|
| Camera and microphone capture | `navigator.mediaDevices.getUserMedia()` | Secure context only (HTTPS, `file:` or localhost). Always prompts; rejects with `NotAllowedError` / `NotFoundError`. Browsers must show an in-use indicator. Constraints can request `deviceId`, `width`, `height`, `frameRate`, `sampleRate`, `sampleSize`; the browser may return a different mode if an exact match is not available (so we must re-check the actual track settings, not trust the request). |
| List devices | `enumerateDevices()` | Labels and non-default devices appear only after permission is granted (or a stream is active). The list omits devices blocked by Permissions Policy. So the device picker is empty or unlabelled until the user consents once. |
| Pick the speaker | `selectAudioOutput()` then `HTMLMediaElement.setSinkId()` | `selectAudioOutput` is marked experimental, needs transient user activation (a click), and grants access to the chosen output. Non-default outputs need that user choice. |
| Audio processing | Web Audio (`AudioContext`, `AudioWorklet`) | Needed to resample and quantise mic audio and to play amp output. Not verified beyond the AudioWorklet overview. |
| Serial / USB / HID | Web Serial, WebUSB, WebHID | Electron routes these through `select-*-device` events and `setDevicePermissionHandler`, so the app can show its own picker. Only relevant for later "real hardware bridge" work. Not needed for camera/mic/speaker. |
| Bluetooth | Web Bluetooth | NOT researched. UNVERIFIED. Out of scope for phase 1. |

## 3. Per-component limits (the simulated part must never exceed the real one)

The host device is richer than the part. The part model sits between the host stream and the firmware and clamps it.

| Component | Limits from the datasheet I read | Rule |
|---|---|---|
| OV2640 camera (ESP32-S3-CAM boards) | Array 1600x1200 (UXGA). Max frame rate 15 fps at UXGA/SXGA, 30 fps at SVGA, 60 fps at CIF. Output formats: YUV422/420, RGB565/555, 8-bit compressed (JPEG), raw RGB. Windowing/scaling from SXGA down to 40x30. | Downscale the host frame to the frame size the firmware selected, never above 1600x1200. Cap delivered fps to the table for that size. Convert to the pixel format the firmware chose. Drop frames, do not queue. Which sensor a given ESP32-S3-CAM board carries (OV2640 vs OV5640) is UNVERIFIED per board; the limits must come from the board's sensor field. Note: our current FRAME_SIZES list also has HD 1280x720 and 240x240, which are esp32-camera driver sizes, not OV2640 datasheet modes. UNVERIFIED which of those the OV2640 can really output at what fps. |
| INMP441 I2S microphone | 24-bit I2S, 61 dBA SNR, sensitivity -26 dBFS at 94 dB SPL, frequency response 60 Hz to 15 kHz (-3 dB point 15 kHz), noise floor -87 dBFS. Word-select (sample) rate fWS 7.8 to 50 kHz, SCK 0.5 to 3.2 MHz (datasheet timing table, read in the follow-up pass). | Resample host audio to the I2S rate the firmware configured. Low-pass at 15 kHz. Scale so a 94 dB SPL tone reads -26 dBFS. Add the -87 dBFS noise floor. Quantise to 24 bits (placed MSB-first in the slot width the firmware set). Mono per chip (left or right by the L/R pin). Accept only 7.8-50 kHz; outside that the part outputs nothing. A host mic has no calibrated SPL, so the SPL-to-dBFS mapping must be a user-set gain, labelled generic-model. |
| MAX98357A I2S amp + speaker | 8 kHz to 96 kHz sample rates, 3.2 W into 4 ohm at 5 V, selectable gain, left/right/(L+R)/2 mix, shutdown via SD_MODE. | Accept only 8-96 kHz; outside that, play silence and flag it. Apply the gain set by the GAIN_SLOT pin (3, 6, 9, 12 or 15 dB: GND via 100k = 15, GND = 12, unconnected = 9, VDD = 6, VDD via 100k = 3), then clip at full scale (the existing model already reports clipping). Cap output level on the host so a firmware bug cannot blast the user (see section 6). The part does not run without VDD in its range (existing model checks 2.5-5.5 V). |

Accuracy label for all host-backed parts: **vendor-model** for the digital limits above (they come from datasheets), **generic-model** for acoustic/optical behaviour (lens, SPL, speaker response).

## 4. Consent and permission prompts

Principle: no silent access. Nothing is opened at app start, at project load, or because a firmware asks.

1. A host-backed part starts in "simulated source" mode (the existing synthetic tone and test image). Switching to the real device is a user click on that part's inspector.
2. The click opens our own dialog first: which part, which device class, "this part will see your real camera/microphone". Only after that does the app call `getUserMedia`, so the browser/OS prompt follows an obvious cause.
3. Device choice: after one consent, `enumerateDevices()` fills a picker (cameras, mics, speakers). If there are several microphones the user picks; the choice is stored per part, but the permission is re-asked each session (not persisted by us).
4. The speaker choice uses `selectAudioOutput()` from a click (it requires one).
5. Revocation is one click (the part's "Use real device" toggle), and closing the project or switching to the simulator route stops all tracks.
6. Firmware cannot trigger a prompt. A firmware read of an un-consented part just gets the synthetic source.

## 5. Electron (desktop) handling

Current state of desktop/security.cjs and desktop/main.cjs at bbec8bd (I read them):
- contextIsolation true, sandbox true, webSecurity true. Good, matches the checklist.
- `ALLOWED_PERMISSIONS = ['media', 'clipboard-sanitized-write']`, granted for the app origin. The `media` permission in the Electron docs covers camera, microphone AND speakers. So today the app origin is **silently allowed** to use the camera and mic if the page asks. This is not deny-by-default with per-device consent, and it conflicts with this feature's requirement. The Permissions-Policy header is `camera=(self), microphone=()`.
- The renderer's CameraPreview already calls `getUserMedia({video:{width:640,height:480}})` with no device choice and no indicator beyond the preview.

Proposed change (phase 2, not now):
- Deny `media` by default. Do not keep it in `ALLOWED_PERMISSIONS`.
- Add an in-memory consent map owned by the main process: `{partId, deviceId, kind, grantedAt}`, filled only by an IPC message from the renderer that came from our own consent dialog (a user gesture, from the app origin, validated sender frame). `setPermissionRequestHandler` and `setPermissionCheckHandler` allow `media` only if a consent entry exists for the requested kind (use `details.mediaTypes`: the session docs say a `media` request carries a MediaAccessPermissionRequest and `details.mediaTypes` lists which of camera and microphone was asked; `display-capture` is a separate permission and stays denied). Allow one request per consent, then clear it.
- `microphone` in Permissions-Policy changes from `()` to `(self)` only when the feature ships.
- macOS and Windows also have OS-level camera/mic permission. The app cannot override it. First-run behaviour per OS: UNVERIFIED, must be tested on real machines. `NSCameraUsageDescription`/`NSMicrophoneUsageDescription` entries in the macOS bundle are needed (UNVERIFIED that they are present today; check desktop/macos).
- Web Serial/USB/HID stay denied. If a later phase needs them, use Electron's `select-serial-port` / `select-usb-device` events with our own picker.

## 6. Indicators and safety

- While any host camera or mic stream is live: a persistent badge in the toolbar ("Camera live: part U1" / "Microphone live: part U2") plus a red dot on that part on the canvas. Both clickable to stop. The browser's own indicator is required by the spec per MDN but we must not rely on it, especially in Electron where the OS indicator is the only one.
- Stream stops on: toggle off, part deleted, project closed, simulation route left, tab hidden for a long time (decision needed).
- No recording and no network upload of host audio/video. Frames and samples stay in memory, in the renderer. The existing CSP `connect-src` allowlist stays unchanged. Saved projects never contain host frames or audio.
- Speaker safety: a hard host-side output cap (start at roughly -12 dBFS after the amp model) with a fade-in, a mute button on the part and a global mute. Clipping from the part model must not become full-scale host output. Feedback loop (speaker into the same mic): warn and, by default, enable echo cancellation on the mic track (`echoCancellation` is a standard constraint; behaviour in Electron UNVERIFIED).
- Privacy of labels: device labels are shown in our UI only and never stored in a project file.

## 7. Proposed defaults, pending Ahmed (set by main at 12:34, NOT decided by Ahmed)

1. Phase order: camera, then microphone, then speaker.
2. Strict real-component limits by default. This one follows Ahmed's own request (limit each simulated part to what the real component can do). Any "unlimited" mode, if added later, must be labelled visual-only and be off by default.
3. Remember the device choice per project, with an easy revoke. Must be easy to change (a setting, off-able) (one click clears the choice and stops the stream). The choice is stored, the browser/OS permission is not.
4. Pause or stop streams when the app is backgrounded (hidden tab, minimised window, simulation route left). Must be easy to change (a setting).

Implementation is on hold until the reviewer's requirements arrive.

## 7b. Open questions (previous list, now answered above)

1. Phase order: camera first, then mic, then speaker? (Suggested: speaker and mic share the audio plumbing, so mic + speaker together after camera.)
2. Should the OV2640 limit be strict (UXGA 15 fps) even though it makes the demo feel slow? (Suggested: yes, strict by default, with an explicit "Unlimited (not real)" toggle labelled visual-only.)
3. Remember the chosen device per part across sessions (the choice, not the permission)? Suggested: yes.
4. Stop streams when the window loses focus or goes to the background? Suggested: stop camera, keep mic only if the user opted in.

## 8. UNVERIFIED list (after the follow-up pass)

- Which sensor each ESP32-S3-CAM board carries (OV2640 vs OV5640). Board-specific, no single official source found.
- Real fps for sizes the OV2640 datasheet does not list (HD 1280x720, 240x240, VGA and so on). Rule: use the next larger datasheet mode's rate (see section 9).
- Web Audio details (resampler quality, AudioWorklet latency), Web Bluetooth, Web Serial/USB/HID MDN pages.
- Behaviour of `selectAudioOutput` inside Electron (marked experimental on MDN); web build needs a default-speaker fallback.
- OS first-run prompts on macOS, Windows, Linux, and whether unsigned macOS builds fail without usage-description keys (see section 9).
- Echo cancellation behaviour in Electron and its interaction with the speaker model.
- The ESP32-S3 TRM (I2S/camera peripheral limits on the MCU side).

## 9. Verified in the follow-up pass

- INMP441: fWS 7.8-50 kHz, fSCK 0.5-3.2 MHz, 24-bit, passband 0.423 x fS (TDK datasheet).
- MAX98357A gain: 3/6/9/12/15 dB set by GAIN_SLOT as listed in section 3 (Analog Devices datasheet electrical table).
- OV2640 maximum rates: UXGA/SXGA 15 fps, SVGA 30 fps, CIF 60 fps; scaling from SXGA down to 40x30; windowing up to 1632x1220 (datasheet). The driver's frame-size list (esp32-camera sensor.h) is generic: it goes up to 2592x1944 (5 MP) because the same enum serves other sensors. So `framesize_t` is not an OV2640 limit. Our camera model's FRAME_SIZES (src/simulation/camera.ts) tops out at UXGA, which is right for the OV2640, but it also lacks 128x128 and 320x320 that the driver enum has. Rule for host limits: clamp by the sensor field of the board, using the datasheet table, and for sizes not in the table use the rate of the next larger datasheet mode (conservative).
- Electron: `media` request `details.mediaTypes` exists (session docs). `media` covers camera, microphone and speakers.
- W3C Media Capture: tracks are stopped with `stop()` and the source stops when all its tracks stop; used for the revoke and background-pause design. Constraints `frameRate`, `sampleRate`, `sampleSize`, `echoCancellation` and `resizeMode` exist on MediaTrackSettings (MDN). The spec text I read confirms the stop semantics; the exact user-agent indicator wording I saw only in MDN, not in the part of the spec I read.
- Desktop packaging gap, FOUND IN OUR REPO: neither desktop/package.json (mac block) nor scripts/build-apps.mjs's Info.plist contains NSCameraUsageDescription or NSMicrophoneUsageDescription, and there are no entitlements. Whether an unsigned macOS build then fails or just never prompts is UNVERIFIED (I did not test on a Mac), but the keys must be added before the camera or mic feature ships on macOS.

## 10. Reviewer requirements (design approved at 825a765f)

These were relayed by main (an internal agent message); I could not independently verify the reviewer's approval, so treat this section as relayed, not confirmed. Only these eight were named in the relay I received (consent, heartbeat, badge, no-exfil test, speaker limiter + mute, prompt hygiene, tests, macOS plist). The reviewer said nine, so ONE REQUIREMENT IS MISSING FROM THIS LIST and must be added when main sends it.

1. **Per-kind, single-use consent keyed by (partId, deviceId, kind).** The main process keeps the consent map. A consent entry is created only from our own dialog, covers exactly one kind (`video` now; `audio` later, never both in one grant), and is consumed by one permission request. A later request needs a new consent. Replaces the blanket `media` allowance.
2. **Heartbeat revoke.** The renderer sends a heartbeat while a stream is live. If it stops (renderer crash, hang, hidden window), the main process revokes the consent and the stream is stopped. Revoke is also one click for the user.
3. **App-owned indicator badge.** A persistent in-app badge ("Camera live: <part>") whenever a host stream is live. It is rendered by the app, not left to the OS or browser indicator, and cannot be hidden by project content.
4. **No-exfiltration guard test.** A test that fails if host frames or samples can reach any network path: CSP `connect-src` unchanged, no `fetch`/`XHR`/`WebSocket`/`sendBeacon` use in the host-device modules, frames never serialised into a project file, localStorage, or IPC to anywhere but the in-process simulator.
5. **Host-side speaker limiter and mute.** Output level cap with fade-in on the host side, plus a per-part and a global mute (section 6).
6. **Prompt hygiene.** Prompts only follow a visible user action; no prompt at start-up, project load, or from firmware. Our dialog explains which part and which device before the OS/browser prompt appears. Denial leaves the part on its simulated source with a clear message.
7. **Tests first.** Every phase starts with red tests (consent map, handlers, limiter math, heartbeat timing, badge, no-exfil) and the local gate must pass.
8. **macOS Info.plist.** Add NSCameraUsageDescription (phase 1) and NSMicrophoneUsageDescription (phase 2) to both the electron-builder mac config and scripts/build-apps.mjs, plus entitlements if signing is ever enabled.

Urgent fix done first (branch p0/host-camera): the `media` permission is camera-only. The request handler requires `details.mediaTypes` to be exactly `['video']`. The check handler gets a singular `details.mediaType` (Electron session docs), so it requires `'video'`. Both deny audio, empty, missing or unknown.
