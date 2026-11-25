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

NOT opened: the W3C Media Capture spec, Web Audio API spec pages (beyond AudioWorklet), Web Bluetooth/Serial/USB
MDN pages, the ESP32-S3 TRM, esp32-camera driver docs, Chromium or Electron source. Anything about them below is marked UNVERIFIED.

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
| INMP441 I2S microphone | 24-bit I2S, 61 dBA SNR, sensitivity -26 dBFS at 94 dB SPL, frequency response 60 Hz to 15 kHz (-3 dB point 15 kHz), noise floor -87 dBFS. The sample-rate range is set by SCK in the datasheet; I did not extract the exact min/max fS. | Resample host audio to the I2S rate the firmware configured. Low-pass at 15 kHz. Scale so a 94 dB SPL tone reads -26 dBFS. Add the -87 dBFS noise floor. Quantise to 24 bits (placed MSB-first in the slot width the firmware set). Mono per chip (left or right by the L/R pin). Exact fS limits: UNVERIFIED (to extract). A host mic has no calibrated SPL, so the SPL-to-dBFS mapping must be a user-set gain, labelled generic-model. |
| MAX98357A I2S amp + speaker | 8 kHz to 96 kHz sample rates, 3.2 W into 4 ohm at 5 V, selectable gain, left/right/(L+R)/2 mix, shutdown via SD_MODE. | Accept only 8-96 kHz; outside that, play silence and flag it. Apply the gain setting, then clip at full scale (the existing model already reports clipping). Cap output level on the host so a firmware bug cannot blast the user (see section 6). The part does not run without VDD in its range (existing model checks 2.5-5.5 V). The exact gain steps (3/6/9/12/15 dB) are UNVERIFIED in my reading (I saw 12 dB and 15 dB mentioned, not the full table). |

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
- Add an in-memory consent map owned by the main process: `{partId, deviceId, kind, grantedAt}`, filled only by an IPC message from the renderer that came from our own consent dialog (a user gesture, from the app origin, validated sender frame). `setPermissionRequestHandler` and `setPermissionCheckHandler` allow `media` only if a consent entry exists for the requested kind (use `details.mediaTypes` from the request, which the session docs list for media requests; exact field names: UNVERIFIED, I only saw the doc list `MediaAccessPermissionRequest`). Allow one request per consent, then clear it.
- `microphone` in Permissions-Policy changes from `()` to `(self)` only when the feature ships.
- macOS and Windows also have OS-level camera/mic permission. The app cannot override it. First-run behaviour per OS: UNVERIFIED, must be tested on real machines. `NSCameraUsageDescription`/`NSMicrophoneUsageDescription` entries in the macOS bundle are needed (UNVERIFIED that they are present today; check desktop/macos).
- Web Serial/USB/HID stay denied. If a later phase needs them, use Electron's `select-serial-port` / `select-usb-device` events with our own picker.

## 6. Indicators and safety

- While any host camera or mic stream is live: a persistent badge in the toolbar ("Camera live: part U1" / "Microphone live: part U2") plus a red dot on that part on the canvas. Both clickable to stop. The browser's own indicator is required by the spec per MDN but we must not rely on it, especially in Electron where the OS indicator is the only one.
- Stream stops on: toggle off, part deleted, project closed, simulation route left, tab hidden for a long time (decision needed).
- No recording and no network upload of host audio/video. Frames and samples stay in memory, in the renderer. The existing CSP `connect-src` allowlist stays unchanged. Saved projects never contain host frames or audio.
- Speaker safety: a hard host-side output cap (start at roughly -12 dBFS after the amp model) with a fade-in, a mute button on the part and a global mute. Clipping from the part model must not become full-scale host output. Feedback loop (speaker into the same mic): warn and, by default, enable echo cancellation on the mic track (`echoCancellation` is a standard constraint; behaviour in Electron UNVERIFIED).
- Privacy of labels: device labels are shown in our UI only and never stored in a project file.

## 7. Open questions for approval

1. Phase order: camera first, then mic, then speaker? (Suggested: speaker and mic share the audio plumbing, so mic + speaker together after camera.)
2. Should the OV2640 limit be strict (UXGA 15 fps) even though it makes the demo feel slow? (Suggested: yes, strict by default, with an explicit "Unlimited (not real)" toggle labelled visual-only.)
3. Remember the chosen device per part across sessions (the choice, not the permission)? Suggested: yes.
4. Stop streams when the window loses focus or goes to the background? Suggested: stop camera, keep mic only if the user opted in.

## 8. UNVERIFIED list

- OV2640 vs OV5640 per ESP32-S3-CAM board, and which esp32-camera frame sizes the OV2640 supports at what fps.
- INMP441 exact sample-rate range, and the MAX98357A gain table.
- Web Audio details (resampler quality, AudioWorklet latency), Web Bluetooth, W3C Media Capture spec.
- Electron `details.mediaTypes` field shape and the behaviour of `selectAudioOutput` inside Electron (it is marked experimental on MDN).
- OS-level first-run prompts on macOS, Windows, Linux, and whether macOS usage-description keys are already in the bundle.
- Echo cancellation behaviour in Electron and how it interacts with the speaker model.
- Browser support: `selectAudioOutput` and `setSinkId` are not available everywhere; the web build needs a fallback to the default speaker.
