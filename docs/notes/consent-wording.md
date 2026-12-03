# Consent wording for actions that run code on the user's machine

Companion to the accuracy labels in `docs/validation/TEMPLATE.md` ("Accuracy labels (what the UI may claim)"). Accuracy labels say how far a simulated result can be trusted. This note says what a consent screen may claim. Read both before adding a screen that runs a toolchain, a script or a project's own code. Do not write a third convention.

Status: this describes the ESP-IDF build dialog as built on branch `p0/idf-ui-consent-merged` (c2445a62, see `docs/notes/idf-build-ui.md`). It is not on develop until that branch lands. The honest limits in `server/idfBuild.mjs` (header, "Honest limits") are the source for the claims below.

## What the screen does

- Consent is asked every time. It is never remembered, not per project, not per session.
- The screen names the IDF folder, the IDF version, the project, and the exact command that will run.
- It says: only build projects you trust. Reason: a build runs the project's own CMake files and component scripts with the user's rights.
- Cancel has focus when the screen opens. Nothing runs until the user presses Build.
- Every call is POST. Nothing runs on page load and nothing is on by default.
- The text is English only, like the sibling modals. Not translated.

## What the text must not claim

1. Say "path and version", never "this exact install". The pin covers the IDF path string and version string only. If export.sh or the toolchain contents change at the same path and version, nothing notices.
2. Do not say the whole request is locked. Folder and command are not pinned. They can change to a different allowed project or command. That is acceptable because the screen shows the project and command and they are sent in the same request.
3. Do not say sandboxed, contained or isolated. A project's own build scripts run with the user's rights. The screen warns; it does not contain. The cleaned environment limits what leaks (no tokens or proxies), it is not a sandbox.
4. Do not call the `confirmed` flag "user consent". It is a drift pin: it proves the caller saw the path and version that were reported and that they have not changed since. The server cannot tell a user click from any local caller that passes the loopback Host check and the `x-studio-request` header, and `confirmed` is echoed by the client. The real consent is the user choosing the IDF folder and seeing it on the screen before a build. Keep the DRIFT PIN wording in the source as it is.
5. Do not claim a real ESP-IDF run works. Only a stub `idf.py` has been run. Windows and macOS are unverified.

## Smaller limits worth stating once

- The realpath check is not atomic with the later use of the path. The trust is the user's own shell profile, not isolation.
- In `/idf/image` the window between the realpath check and the read is size-capped. Worst case is wrong bytes, not an escape. `/idf/image` never writes.
- Only repo-linked projects can build.

## Accuracy statement on a build result

A build result points at the board's own accuracy label (`generic-model` for anything electrical or timing). A built or loaded image is firmware, not a measurement from a real device.
