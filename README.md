# Circuit Studio

Circuit Studio is a browser-based electronics and microcontroller simulator. It runs real firmware on emulated microcontrollers and simulates the analog circuit wired around them, in the same schematic. It is built for physics-level fidelity rather than behavioural blocks: the aim is that a circuit behaves the way the same circuit behaves on a bench, including the parts of that behaviour that are inconvenient.

The interface is available in Egyptian Arabic, Modern Standard Arabic and English.

**Status: in development.** There is no packaged release. The project runs from source, on the `develop` branch. Interfaces, project files and internal APIs change without notice.

## Contents

- [What works today](#what-works-today)
- [Limitations](#limitations)
- [Building and running from source](#building-and-running-from-source)
- [Quality gate](#quality-gate)
- [Architecture](#architecture)
- [Third-party code and licence policy](#third-party-code-and-licence-policy)
- [Licence](#licence)
- [Contributing](#contributing)

## What works today

### Firmware execution

Real machine code runs on an emulator for each of these targets:

| Target | Runner | Notes |
| --- | --- | --- |
| ESP32 (classic) | `esp32sim` | Xtensa. Needs the pinned mask ROM installed to run. |
| ESP32-S3 | `esp32sim` | Xtensa. Needs the pinned mask ROM installed to run. |
| ESP32-C3 | `esp32sim` | RISC-V, so no mask ROM is required. |
| RP2040 | `rp2040js` | Cortex-M0+. |
| AVR ATmega328P | `avr8js` | AVR8. |

The ESP32 emulator core is `esp32sim`, an independent, from-scratch Rust MCU emulator compiled to WebAssembly. It is MIT licensed. This repository pins an upstream commit and carries local patches on top. TODO: upstream repository URL and the pinned commit hash.

RP2040 and AVR are emulated by two other third-party libraries, `rp2040js` and `avr8js`, both MIT licensed and both used as npm dependencies rather than vendored. They are not part of `esp32sim` and they are not this project's code.

### Circuit capture and analog simulation

- Schematic capture with a parts library. The netlist produced from the schematic is what the solver consumes.
- Analog simulation through a real modified nodal analysis (MNA) solver.
- Parts with solver models: resistors, capacitors, inductors, diodes, zeners, BJTs, MOSFETs, logic gates, LEDs, motors, H-bridge, optocoupler, level shifter.

### Instruments

Oscilloscope, plotter, logic analyser, serial monitor, and CPU and monitor views. Instruments attach to any net.

### Firmware build and upload

- ESP-IDF builds run against your own ESP-IDF installation.
- hex, bin, elf and uf2 files can be uploaded and are parsed.

## Limitations

These are current, not temporary wording. Do not plan around them until they change in the repository.

- **No PCB layout.** Circuit Studio stops at the schematic. Netlist export is the bridge to a layout tool.
- **No Arduino or AVR C compile path yet, and no STM32 C compile path.** STM32 runs on a Thumb-subset runner rather than on compiled C.
- **MicroPython is an interpreter, not the real VM.** Code that depends on MicroPython VM behaviour can differ.
- **The Wi-Fi model is synthetic.** There is also no networking between two MCUs in one project yet.
- **Compiling is desktop only.** The browser build takes uploaded binaries; it does not compile firmware.

If this list and any other description of the project disagree, this list is current. Open an issue so the other description gets fixed.

## Building and running from source

Prerequisites:

- Node.js and npm. TODO: minimum supported Node version.
- git.
- For firmware builds: your own ESP-IDF installation. TODO: supported ESP-IDF versions, and which toolchains each target needs.

```
git clone https://github.com/ahmedaymantarboush/Tarboush-Circuit-Studio.git
cd Tarboush-Circuit-Studio
npm install
npm run build:web
npm run serve
```

`npm run build:web` builds the web application. `npm run serve` serves it.

### Everyday commands

```sh
npm start          # dev server, opens the browser
npm run desktop    # the Electron window instead of the browser
npm test           # the test suite
npm run build      # production build, plus the standalone HTML and app bundles
npm run serve      # serve the built app and the local backend, offline
```

`npm start` installs dependencies on first run, pinned by `package-lock.json`. `npm run serve` serves the built app and the local backend (git, project folders, toolchain discovery) with no dev server and no network; the desktop app embeds the same backend. AI features need internet, everything else works offline.

TODO: confirm `npm install` is the only install step, and document the desktop build commands.

## Quality gate

`npm run gate` needs the engine, the Xtensa toolchain and Chrome installed, and fails with the exact install commands when one is missing. See docs/LOCAL-CI.md ("The gate needs the engine, Chrome and the toolchain").

To diff what every test's sketch printed across two builds (a language change), run `CORPUS_DUMP_DIR=/tmp/dump-a npm run test:unit -- --reporter=json --outputFile=/tmp/dump-a/vitest.json` on the first build, the same with a second directory on the second, then `node scripts/corpus-dump-merge.mjs /tmp/dump-a` and `... /tmp/dump-b` and diff the two `dump.json` files. The setup file records the sha and whether the tree was dirty in `run.json`, the merge reads the total test count from the JSON reporter output, and it refuses to write a dump below the case floor (`--floor`, 3000 by default), so a partial run cannot pass for a complete one. It also refuses a `run.json` with an empty sha, and with `--require-clean` a run that did not record a clean one (a failed count, or no count at all), so a failing run cannot pass for a baseline either. The dump is inert without the variable, and two runs of one build produce identical files.

A dump is only a baseline if it was taken the same way as the comparison run: the same environment (the gate's `ESP32SIM_REQUIRED=1`, or the fixture tests fail and show up as changes), the same suite selection, and a clean tree at a known sha. And a clean diff covers the third of the suite that prints at all (about 3630 cases out of 10688 tests; most tests never touch an engine), so read it as evidence about those cases, not about every sketch. A dump is never committed: it describes one run of one tree, so the gate refuses to start while a dump-shaped file is in the package root, staged or not, or among the files git lists anywhere in the tree, tracked or untracked, and it recognises the two files a run leaves before the merge (`run.json` and `worker-<n>.jsonl`) as well as the merged dump. A file the scan cannot open is named in the summary rather than passed over. Gitignored directories below the root are not walked, so a dump under one of them would not be seen (an ignored file at the root still is, since the root scan never asks git), and the run refuses to write there at all: `CORPUS_DUMP_DIR` is checked against the package root, following symlinks on both sides, and a value that resolves inside the repository stops the run, naming both paths. The root is the nearest directory carrying `.git`; a source export without one falls back to the directory the run started in, so it has no protection above that directory. Both scans are anchored to the package root rather than the current directory, so running the gate from a subdirectory cannot blind them, and if git cannot name the work tree the gate says so on stdout and in its summary rather than passing quietly.

## Brand assets

SVG masters live in `public/brand/` (`logo-icon`, `logo-horizontal`, `logo-transparent`, `logo-mono`, `favicon`, `og-image`). Primary color: Copper Orange `#E8772E`.
In the UI use `<BrandLogo variant="icon|mark|horizontal|mono|favicon" />` (gradient ids are scoped per instance).
Raster icons (PNG/ICO/ICNS) are generated from those SVGs — see `scripts/brand-assets.sh`.

## Architecture

Circuit Studio is five layers with narrow contracts between them: the UI, the engine ABI (a WebAssembly boundary), the emulator core (`esp32sim`), the MNA solver, and the parts library. Firmware toolchains sit outside all of it, as external programs.

[ARCHITECTURE.md](ARCHITECTURE.md) describes each layer, the boundary to external toolchains, and where to start for each kind of change.

## Third-party code and licence policy

The rule is simple: nothing whose licence forbids commercial use goes into this codebase, neither source nor libraries.

- **Source and libraries in the repository** must permit commercial use and redistribution.
- **Toolchains and system emulators** are invoked as external programs. They are never vendored and never linked against. This is also how GPL-licensed tools are used without affecting the licence of this project.
- **The emulator core** `esp32sim` is an independent MIT-licensed project. Its upstream commit and our local patches are pinned. TODO: record both in the dependency ledger.

### Checking a dependency before you add it

1. Find the licence of the exact version you intend to add: the `LICENSE` file in its repository, or its package metadata. A package with no licence file is not usable, whatever its README says.
2. Read it for two things: whether it permits commercial use, and whether it permits redistribution.
3. Check whether it is copyleft. Copyleft libraries cannot be linked into this codebase. A tool that is only run as an external program is a different case: say so in the pull request and keep the invocation external.
4. Record the dependency and its licence in the dependency ledger (TODO: path) in the same pull request that adds it.

### What the project will refuse

- Anything that forbids commercial use, including non-commercial and research-only licences.
- Code with no licence at all.
- Copyleft code linked into the codebase, or copied into it.
- Prebuilt binaries whose source and licence cannot be identified.
- A dependency whose licence you could not establish, even if it looks permissive.

If you are unsure, ask in the pull request before writing code around it. Removing a dependency later costs more than not adding it.

## Licence

Circuit Studio is licensed under the Apache License, Version 2.0. The full text is in [LICENSE.md](LICENSE.md). Copyright 2026 Ahmed Tarboush.

Third-party components keep their own licences regardless of what is chosen here.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers the branch and review rules, adding a part, the dependency check, and the checks to run before opening a pull request. [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) states what is expected in project spaces. [SECURITY.md](SECURITY.md) says how to report a vulnerability privately.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): layers, boundaries, where to start.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to work on this repository.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): what is expected in project spaces.
- [SECURITY.md](SECURITY.md): private vulnerability reporting.
- [LICENSE.md](LICENSE.md): the Apache License, Version 2.0.
