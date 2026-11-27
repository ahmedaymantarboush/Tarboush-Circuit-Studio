# Build boundary for compiling a sketch to an ESP32-S3 image (design note, no code)

Status: proposal only. Nothing here is implemented.

Decision recorded (reported by Main as Ahmed's decision, 2026-11-27 22:00): the user installs arduino-cli themselves and adds it to PATH; the app finds and uses it. No compiler is bundled in the app. The app will run third-party native code that it did not build. Whether that runs sandboxed (Option S) or not (Option U) is not decided by this: Ahmed's message approved looking for arduino-cli on PATH, not an isolation policy. Option S or U per OS stays open.

Still needed from Ahmed, explicitly, when implementation starts (this decision does not cover them): (1) Option S or Option U per OS, (2) consent to the app running native build tools on the user's machine, (3) the provisioning step for the multi-GB core, (4) licence review sign-off. Until he approves these, nothing in this note is built.

## 1. Goal
Let a user run an Arduino sketch on the emulated Xtensa CPU (esp32sim) by building it to a merged flash image of the kind `validateMergedImage` already accepts for `esp32-s3`.

## 2. What was tested (2026-11-27, Linux sandbox only)
- arduino-cli 1.6.0 with `esp32:esp32` core 4.0.0 (as reported by `arduino-cli core list`). Tools installed with it: esp-x32 2512, esptool_py 5.3.1, esp32s3-libs 4.0.0, mklittlefs 4.0.2-db0513a, mkspiffs 0.2.3.
- A blink + Serial sketch for `esp32:esp32:esp32s3` compiled in about 55 s on one CPU, with `-e` and `--output-dir`. It produced a 4 MiB `*.merged.bin` with chip id 9.
- `validateMergedImage` returned ok for that file against the `esp32-s3` tuple.
- Sizes (about 2.1 GB downloaded, 2.4 GB on disk) were measured in the same sandbox run with `du` on the arduino-cli downloads and data directories after `arduino-cli core install esp32:esp32` finished.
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
- Spawn rule, restated: `shell: false`, an argv array, fixed subcommand and flags. No string is ever joined into a command line.
- Path syntax is checked separately from segments. Windows drive letters and their colon, and the path separators, are validated by an OS-specific parser first (one drive prefix at most, no `\\?\` or device paths, no alternate data streams). The per-segment rule below then applies to each segment.
- Strict path alphabet: every staged path and every root a recipe can see (scratch, build, cache, data, downloads, user and library directories, and the user-picked arduino-cli location) uses only `[A-Za-z0-9._-]` per segment, no leading dash or dot, no spaces, no quotes, no `%`, `$`, backtick, `;`, `&`, `|`, `<`, `>`, parentheses or non-ASCII, and a length cap. Recipes pass these paths through `bash -c` or `cmd /c` text, so anything outside the alphabet is rejected before spawn. For app-owned roots the app generates the names. Exception, stated explicitly: the arduino-cli executable itself (found on PATH or picked by hand) is exempt from the alphabet, because paths like `C:\\Program Files\\...` or `/Users/name/My Tools/...` are normal. It is used only as argv[0] of an argv-array spawn with `shell: false`, and its path is never put into a recipe string, a config file, an environment value or a log line that a recipe could read. It still must contain no NUL, newline, control character or quote, must pass the static checks below, and its directory is not a recipe-visible root. If a later design needs that path inside a recipe-visible string, it must be copied to an app-generated safe root instead (keeping the identity checks). A user-picked executable or data location that fails the check is refused, or the app copies or links it into an app-generated safe root. That copy or link must not bypass executable identity (the recorded hash and version) or the immutable-tree checks, and every directory ancestor of a root is checked (no symlinks, junctions or reparse points anywhere on the path).
- Fixed safe staging names: the sketch is copied to an app-chosen absolute scratch path as `stage/sketch/sketch.ino`. The user's sketch or project name is never placed in a recipe string, a shell string or a path that a recipe sees.
- Reads of the source project during staging use the same no-follow handle checks as the output read (lstat, open without following, fstat on the handle, regular file only, size cap), not path-based copies.
- Copy rule: walk the project tree ourselves. First, every name on the reject list below (`build_opt.h`, `partitions.csv`, `bootloader.bin`, response files, `sketch.yaml`) is refused by exact name before any extension check, so the `.h` allow-list entry never lets `build_opt.h` through. Then copy only regular files with an allow-listed extension (`.ino`, `.h`, `.hpp`, `.c`, `.cpp`, `.S`) and within size and count caps. Reject traversal (`..`), absolute names, symlinks, Windows junctions, reparse points and special files. No dot-directories.
- Sketch-local inputs the platform would otherwise pick up from the sketch folder, with the proposed answer for each (the platform reads them by name):
  - `build_opt.h`: build-option input that adds compiler flags. Proposal: reject, with a clear message. Deliberate support would need a flag allow-list.
  - `partitions.csv`: proposal: reject in the first version (the default table is what `validateMergedImage` is shaped for). Later support needs the same bounds as the image check.
  - `bootloader.bin`: proposal: reject. A user bootloader is a prebuilt binary that would run in the emulated ROM boot path.
  - Include-path overrides, response files (`@file`), `sketch.yaml` build profiles and any config that crosses the boundary: rejected.

### Config, versions and trust
- Explicit private arduino-cli config, written by the app: its own data, downloads, user and build/cache directories, library directory and no inherited HOME or default `arduino-cli.yaml`. No `additional_urls` beyond the one pinned index.
- Fixed trusted executable, found once at setup, in this order:
  1. Native-tool-execution opt-in first. Nothing from the user's machine is executed until the user has agreed (and, per the open decision, Option S or U for that OS is in force).
  2. Static checks only, no execution: for each PATH entry in order, resolve the candidate to a canonical absolute path and require: a regular file (not a directory, device, network or UNC path, or special file); owner is the current user or an administrator; not group- or other-writable on POSIX; on Windows the Windows equivalent of world-writable applies: the ACLs of the file and of every ancestor directory must not grant write, delete or change-permissions to non-admin, non-owner principals such as Users or Everyone (a Unix-style bit is not enough there; the exact API calls are UNVERIFIED); every ancestor directory passes the same check; no symlink, junction or reparse point on the path; not resolved through the current directory and not inside the project folder; relative and empty PATH entries skipped; script and batch shims (`.cmd`, `.bat`, shell scripts) are refused unless explicitly supported later. Compute SHA-256.
  3. Candidate acceptance: the user is shown the canonical path and SHA-256 and confirms it.
  4. Only then a bounded `--version` run of the accepted candidate (same restricted environment as builds: fixed minimal PATH, no secrets; short timeout; output cap; process containment as in the process section). The version is recorded with the path and hash. Showing a version before acceptance is not allowed, because that would execute an unapproved file.
  Build time: the recorded absolute path is spawned (argv array, `shell: false`), after a fresh identity check (same canonical path, same regular file, SHA-256 equals the recorded one, ancestors still pass). PATH is not searched at build time. An optional non-executing resolution check may compare what PATH would now resolve to against the recorded path; if it differs the app only tells the user and offers to repeat setup. It never runs a new candidate, and the recorded identity stays authoritative. Any identity or ancestor change refuses the build until the user repeats setup. The user can instead pick an absolute path by hand; it goes through the same steps 1 to 4.
- Exact versions: the core and each tool are pinned (the tested set above is the starting point). Libraries are an exact list. If the core, a tool, a library, its provenance or a hook in `platform.txt` changes, re-consent or refuse.
- Disabled: sketch-profile tool installs, upload, serial monitor and signing. Only `compile` runs, with fixed arguments.

### Environment
- Minimal environment built from nothing: no inherited secrets, tokens, proxy variables or `ARDUINO_*` variables. Only values the app sets.

### Processes
- Own process group (POSIX) or Job Object (Windows). A process group does not guarantee that descendants die: a child can start a new session or process group. Real descendant cleanup and resource caps need an OS-enforced container that cannot be escaped (Linux: a PID namespace or cgroup; Windows: a Job Object with kill-on-close and limits; macOS: no equivalent is known to the author, UNVERIFIED). Under Option S this is required. Under Option U the note and the UI state that descendant cleanup and CPU, memory and disk caps are best effort and not guaranteed.
- On timeout, cancel or app exit, kill the whole container or job where one exists, otherwise the process group, and report if any process survived.
- Caps: wall-clock, CPU, memory, process count, scratch disk, log bytes. Hitting a cap is a build failure with a fixed message.
- Logs shown to the user have terminal control sequences stripped and are length-bounded.

### The one artifact
- Read exactly one expected file by a fixed basename derived from the safe staging name (for the staged sketch `sketch.ino` that is `sketch.ino.merged.bin`). No wildcard. The output directory may hold the usual Arduino artifacts from an allow-list (`sketch.ino.bin`, `.bootloader.bin`, `.partitions.bin`, `.elf`, `.map`, `.merged.bin`), which are ignored. Anything else, any link, or more than exactly one `.merged.bin` candidate refuses the build as ambiguous.
- Read it by a bounded handle: lstat, open without following links, fstat on that handle, regular file only, size cap, detect substitution between steps.
- Validate against the fixed S3 tuple (`validateMergedImage`) before replacing the loaded image. On any failure keep the last good image and say so.
- Clean the scratch directory on every exit path (success, failure, cancel, crash on next start).

## 5. Downloads are a separate, privileged provisioning step
Not a side effect of a build, and not a promise of one download forever.
- Who installs: the app, only after an explicit user action that shows the size (about 2 GB downloaded and 2.4 GB on disk for the tested core) and the host list.
- Pinned official package index and exact core and tool versions with integrity checks (the index carries checksums and sizes; the app must verify them and refuse a mismatch).
- Allowed HTTPS hosts and redirect limits, size, time and disk caps, and cancel.
- Archive handling: expanded-size, file-count and path-depth limits, and extraction that rejects traversal (`..`, absolute names), symlinks, hard links, junctions and special files, and refuses to write outside the target root.
- Cache validation before every build: a cryptographic hash (SHA-256) for every executable, every recipe and config file (`platform.txt`, `boards.txt`, `programmers.txt` and the like), every library and build input, and a manifest that must be complete: any unexpected extra file or missing file fails the check. The tree is then made read-only and immutable, or the build runs from a verified private snapshot, so nothing can be replaced between the check and the run. Size alone is never a check.
- Licence notices for each component are shown at install time.
- Updating the core or any tool is a new provisioning step with new consent.

## 6. Desktop interface
- App main frame sender check on every channel, same as the engine channels.
- The renderer sends only a strict project id (a fixed-format string, checked against known projects). Never a path, name, argument, FQBN or environment.
- One bounded build queue (one build at a time), a rate limit, and the main process owns cancellation.

## 7. Licences (preliminary, per component, not a legal conclusion)
- arduino-cli: listed in the repository as GPL-3.0 with a commercial licence available. Not read in full for this note.
- Espressif arduino-esp32 core: its LICENSE.md was opened; read as LGPL-2.1. Toolchain and library components inside the core each carry their own licences and were not audited.
- Distribution route, stated plainly: in this design the app does not bundle the toolchain. The user installs arduino-cli themselves and puts it on PATH (or picks an absolute path), and the app's provisioning step downloads the core and tools from Espressif's own index onto the user's machine at the user's request. That is still redistribution-adjacent (the app causes the copy, shows the licence notices, and keeps them with the cache). Audit obligations before any release: the full licence list of every installed package in the pinned set, whether any component is copyleft in a way that touches how we invoke it, and the notices we must show. This has not been done. Ahmed should confirm with a proper review.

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
- https://github.com/espressif/arduino-esp32/blob/master/platform.txt (upstream master, opened; the hook behaviour in section 3 was read from the installed core 4.0.0 `platform.txt` on disk in the sandbox, which is the tested version)
- https://github.com/espressif/arduino-esp32/blob/master/LICENSE.md (opened; the LGPL-2.1 reading in section 7 comes from it)
