# Consent wording for actions that run code on the user's machine

Companion to the accuracy labels in `docs/validation/TEMPLATE.md` ("Accuracy labels (what the UI may claim)"). Accuracy labels say how far a simulated result can be trusted. This note says what a consent screen may claim. Read both before adding a screen that runs a toolchain, a script or a project's own code. Do not write a third convention.

Status: this describes the ESP-IDF build dialog as built on branch `p0/idf-ui-consent-merged` (see `docs/notes/idf-build-ui.md`). It is not on develop until that branch lands. Update this paragraph in the same commit that lands it, so the note cannot go stale. The honest limits in `server/idfBuild.mjs` (header, "Honest limits") are the source for the claims below.

## What runs, and when

| User action | What runs, with the user's rights |
|---|---|
| Check ESP-IDF, or Set and check in Settings > Toolchain | The selected ESP-IDF's `export.sh`, and if the version file is missing, `idf.py --version`. Nothing from the project. |
| Build | The project's own CMake files and component scripts, through `idf.py`. |

An IDF folder inside the app folder or the projects folder is refused (`assertNotInUntrustedPlace`), when setting it, when reading info and when building. Reason: Check runs `export.sh` from that folder before any build consent, so a downloaded project must not be able to supply that script.

## What the screen does

- Pressing Check or Set runs the selected ESP-IDF's `export.sh` and, if needed, `idf.py --version`, with the user's rights. This happens on the user's click and the UI says so. Nothing in the project runs until the user presses Build.
- The consent screen is asked every time. It is never remembered, not per project, not per session.
- It names the IDF folder, the IDF version, the project, and the exact command that will run.
- It says: only build projects you trust.
- Cancel has focus when the screen opens.
- Every call is POST. Nothing runs on page load and nothing is on by default.
- The text is English only, like the sibling modals. Not translated.

## The consequence, in plain words

A project you did not write can read, change or delete any file your user account can, and use your network, during a build. The screen warns. Nothing prevents it. It is not a sandbox: the cleaned environment only limits which tokens and proxy settings the build inherits.

## What the text must not claim

1. Say "path and version", never "this exact install". The pin covers the IDF path string and version string only. If `export.sh` or the toolchain contents change at the same path and version, nothing notices.
2. Do not say the whole request is locked. Folder and command are not pinned. They can change to a different allowed project or command. That is acceptable because the screen shows the project and command and they are sent in the same request.
3. Do not say sandboxed, contained or isolated.
4. Do not call the `confirmed` flag "user consent". It is a drift pin: it proves the caller saw the path and version that were reported and that they have not changed since. The server cannot tell a user click from any local caller that passes the loopback Host check and the `x-studio-request` header, and `confirmed` is echoed by the client. The source says the real consent is the user choosing `IDF_PATH` and seeing it before the first build. That is the source's own claim, and it covers the IDF folder only. For the project, the consent is the user pressing Build after seeing the project and the command. Choosing a folder is not consent to run arbitrary projects. Keep the DRIFT PIN wording in the source as it is.
5. Do not claim a real ESP-IDF run works. Only a stub `idf.py` has been run. Windows and macOS are unverified.
6. Do not write "only repo-linked projects can build" as a term of the check. What the code checks is a folder-name pattern and that the real path stays inside the projects folder (`resolveProjectDir`). The Build button is hidden for projects that are not repo-linked; the ledger row `idf-build-repo-linked-only` says that.

## Smaller limits worth stating once

- The realpath check is not atomic with the later use of the path. The trust is the user's own shell profile, not isolation. No race between the check and the read has been tested, and it would need local write access to the project folder.
- In `/idf/image` the window between the realpath check and the read is size-capped. Worst case is wrong bytes, not an escape. `/idf/image` never writes.

## Accuracy statement on a build result

A build result points at the board's own accuracy label (`generic-model` for anything electrical or timing). A built or loaded image is firmware, not a measurement from a real device.
