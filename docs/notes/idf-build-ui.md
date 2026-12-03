# ESP-IDF build dialog (idea 6 follow-ups)

Opt-in only. Nothing runs until the user presses a button. All calls are POST.

1. Settings > Toolchain > ESP-IDF: "Set and check" runs POST /idf/path (the export script in that folder, once).
2. Build (ESP-IDF) button, only for an ESP32 board in ESP-IDF mode with a repo-linked project: "Check ESP-IDF", then a consent screen (folder, version, project, command, trust warning, Cancel focused), then "Build". Consent is asked again for every build.
3. "Load into board" reads build/flasher_args.json through POST /idf/image, merges the parts at their offsets, and runs the same image check as a dropped .bin. A refused image is not loaded.

The accuracy statement on the done screen points at the board's own accuracy label. A real ESP-IDF run is not verified (stub only).
