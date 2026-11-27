# Build boundary for compiling a sketch to an ESP32-S3 image (design note, no code)

Status: proposal only. Nothing here is implemented. Option A (user-installed arduino-cli) is Main's working assumption. The final call is Ahmed's, because it makes users install a toolchain and run native code on their machine.

## 1. Goal
Let a user run an Arduino sketch on the emulated Xtensa CPU (esp32sim) by building it to a merged flash image of the kind `validateMergedImage` already accepts for `esp32-s3`.

## 2. What was tested (2026-11-27, Linux sandbox only)
- arduino-cli 1.6.0 with `esp32:esp32` core 4.0.0 (as reported by `arduino-cli core list`). Tools installed with it: esp-x32 2512, esptool_py 5.3.1, esp32s3-libs 4.0.0, mklittlefs 4.0.2-db0513a, mkspiffs 0.2.3.
- A blink + Serial sketch for `esp32:esp32:esp32s3` compiled in about 55 s on one CPU, with `-e` and `--output-dir`. It produced a 4 MiB `*.merged.bin` with chip id 9.
- `validateMergedImage` returned ok for that file against the `esp32-s3` tuple.
- Not tested: booting the image in esp32sim (no engine or ROM there), Windows, macOS, any other core version, libraries, a sketch with `build_opt.h`, `partitions.csv` or `bootloader.bin`.
- Shape validation is not authenticity and not a boot guarantee.

## 3. The real risk: this is native code execution, not a file conversion
Compiling runs the platform's recipes. In core 4.0.0 `platform.txt` the prebuild, postobjcopy and savehex hooks run `/usr/bin/env bash -c` on Linux and macOS, and `cmd /c` or `powershell -Command` on Windows (the `.windows` variants exist upstream, so Windows does not need bash for these hooks; this was read from the file, not run). They run as the user, with the user's files, network and credentials in reach. `shell: false` on our first spawn only covers our own spawn. It does not stop what arduino-cli, the recipes, the hooks or a library's build scripts do after that. Per-project consent is a prompt, not a boundary.

So the design must pick one of these two, in writing, with Ahmed's decision:

### Option S: OS-enforced sandbox (preferred if it can be done on every OS we ship)
Requirements: read-only toolchain and input mounts, a private empty HOME, writes only to one scratch directory, no network, no access to secrets, devices or other projects, and CPU, memory, process-count and disk limits.
- Linux: possible with user namespaces plus a mount and network namespace (for example bubblewrap), cgroup or rlimit caps. Needs checking on each target distro: unprivileged user namespaces are off on some. UNVERIFIED here.
- macOS: `sandbox-exec` exists but is deprecated by Apple. A supported equivalent for a third-party app is not known to the author. UNVERIFIED.
- Windows: Job Objects limit processes, CPU and memory, and AppContainer or a restricted token can limit files and network. Wiring this for a build chain of native tools is substantial. UNVERIFIED.
- If any shipped OS cannot be sandboxed, the build feature is off on that OS, or it falls to Option U there with its own grant.

### Option U: no sandbox, disclosed plainly
The UI says in plain words that building runs third-party programs and scripts on the user's computer with the user's rights and no isolation. It needs a separate explicit grant from Ahmed (recorded as his decision, not inferred), and a separate explicit user opt-in in the app, not tied to a project. Mitigations below still apply but are hygiene, not isolation.

## 4. Rules that apply in both options
### Staging and names
- Fixed safe staging names: the sketch is copied to an app-chosen absolute scratch path as `stage/sketch/sketch.ino`. The user's sketch or project name is never placed in a recipe string, a shell string or a path that a recipe sees.
- Copy rule: walk the project tree ourselves. Copy only regular files with an allow-listed extension (`.ino`, `.h`, `.hpp`, `.c`, `.cpp`, `.S`) and within size and count caps. Reject traversal (`..`), absolute names, symlinks, Windows junctions, reparse points and special files. No dot-directories.
- Sketch-local inputs the platform would otherwise pick up from the sketch folder, with the proposed answer for each (the platform reads them by name):
  - `build_opt.h`: build-option input that adds compiler flags. Proposal: reject, with a clear message. Deliberate support would need a flag allow-list.
  - `partitions.csv`: proposal: reject in the first version (the default table is what `validateMergedImage` is shaped for). Later support needs the same bounds as the image check.
  - `bootloader.bin`: proposal: reject. A user bootloader is a prebuilt binary that would run in the emulated ROM boot path.
  - Include-path overrides, response files (`@file`), `sketch.yaml` build profiles and any config that crosses the boundary: rejected.

### Config, versions and trust
- Explicit private arduino-cli config, written by the app: its own data, downloads, user and build/cache directories, library directory and no inherited HOME or default `arduino-cli.yaml`. No `additional_urls` beyond the one pinned index.
- Fixed trusted executable: the user-picked absolute path is recorded with its hash and version. A change asks again.
- Exact versions: the core and each tool are pinned (the tested set above is the starting point). Libraries are an exact list. If the core, a tool, a library, its provenance or a hook in `platform.txt` changes, re-consent or refuse.
- Disabled: sketch-profile tool installs, upload, serial monitor and signing. Only `compile` runs, with fixed arguments.

### Environment
- Minimal environment built from nothing: no inherited secrets, tokens, proxy variables or `ARDUINO_*` variables. Only values the app sets.

### Processes
- Own process group (POSIX) or Job Object (Windows). On timeout, cancel, or app exit, kill all descendants, not just the child.
- Caps: wall-clock, CPU, memory, process count, scratch disk, log bytes. Hitting a cap is a build failure with a fixed message.
- Logs shown to the user have terminal control sequences stripped and are length-bounded.

### The one artifact
- Read exactly one expected file, `*.merged.bin`, from the scratch output directory by a bounded handle: lstat, open without following links, fstat on that handle, regular file only, size cap, detect substitution between steps.
- Validate against the fixed S3 tuple (`validateMergedImage`) before replacing the loaded image. On any failure keep the last good image and say so.
- Clean the scratch directory on every exit path (success, failure, cancel, crash on next start).

## 5. Downloads are a separate, privileged provisioning step
Not a side effect of a build, and not a promise of one download forever.
- Who installs: the app, only after an explicit user action that shows the size (about 2 GB downloaded and 2.4 GB on disk for the tested core) and the host list.
- Pinned official package index and exact core and tool versions with integrity checks (the index carries checksums and sizes; the app must verify them and refuse a mismatch).
- Allowed HTTPS hosts and redirect limits, size, time and disk caps, cancel, and a cache validation pass before every build (hash or size of the installed tree against the recorded manifest).
- Licence notices for each component are shown at install time.
- Updating the core or any tool is a new provisioning step with new consent.

## 6. Desktop interface
- App main frame sender check on every channel, same as the engine channels.
- The renderer sends only a strict project id (a fixed-format string, checked against known projects). Never a path, name, argument, FQBN or environment.
- One bounded build queue (one build at a time), a rate limit, and the main process owns cancellation.

## 7. Licences (preliminary, per component, not a legal conclusion)
- arduino-cli: listed in the repository as GPL-3.0 with a commercial licence available. Not read in full for this note.
- Espressif arduino-esp32 core: its LICENSE.md was opened; read as LGPL-2.1. Toolchain and library components inside the core each carry their own licences and were not audited.
- We spawn these programs and do not link or ship them in the first design, which would matter for how the licences apply. Ahmed should confirm with a proper review.

## 8. Open decisions for Ahmed
1. Option S or Option U, per OS.
2. Whether `build_opt.h`, `partitions.csv` or `bootloader.bin` are ever supported.
3. Whether the multi-GB provisioning step is acceptable at all.
4. Licence review sign-off.

## Sources opened 2026-11-27
- https://github.com/arduino/arduino-cli/
- https://docs.arduino.cc/arduino-cli/commands-reference/arduino-cli_compile
- https://docs.arduino.cc/arduino-cli/platform-specification
- https://espressif.github.io/arduino-esp32/package_esp32_index.json
- https://github.com/espressif/arduino-esp32/blob/master/platform.txt (and the installed 4.0.0 `platform.txt`, read in the sandbox)
- https://github.com/espressif/arduino-esp32/blob/master/LICENSE.md
