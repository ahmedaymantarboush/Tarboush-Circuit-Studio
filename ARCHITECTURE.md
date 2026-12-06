# Architecture

Five layers, each with a narrow contract to the next. Firmware toolchains are outside all five.

```
 schematic  ──►  netlist  ──►  solver (MNA)  ──►  net voltages / currents
                                    ▲
                                    │ pin and net state, every step
 UI  ──►  engine ABI (WebAssembly)  ──►  emulator core (esp32sim)  ──►  firmware image
 ▲
 └── instruments read nets through the same ABI
```

TODO: replace this sketch with the real data flow once the ABI is documented.

## 1. UI

The schematic editor, the instruments, the part inspector, project and file handling, and the interface languages.

- Draws the schematic and produces the netlist. The netlist is the only thing the simulation side sees of the drawing.
- Hosts the instrument panels: oscilloscope, plotter, logic analyser, serial monitor, CPU and monitor views.
- Holds no simulation state of its own. Everything it shows comes through the engine ABI.
- TODO: framework, and the directory that holds it.

## 2. Engine ABI

The single place the UI and the engine meet. The emulator core is compiled to WebAssembly, and this layer is the surface exported across that boundary: load a firmware image, step the core, read and write pin and net state, attach and read an instrument.

- Changes here are visible on both sides at once. Treat it as a public interface inside the project.
- TODO: where the ABI is defined, and how its version is tracked.

## 3. Emulator core (esp32sim)

A from-scratch Rust MCU emulator, compiled to WebAssembly, MIT licensed, pinned to an upstream commit with local patches. It covers the ESP32 family only:

| Core | Targets |
| --- | --- |
| Xtensa | ESP32, ESP32-S3 |
| RISC-V | ESP32-C3 |

The ESP32 and ESP32-S3 need the pinned mask ROM installed to run. The C3 does not, because its boot path does not require it here. TODO: where the ROM images live and how they are pinned and verified.

Two other targets are emulated by separate third-party MIT libraries, used as npm dependencies and not vendored: `rp2040js` for the RP2040 (Cortex-M0+) and `avr8js` for the AVR ATmega328P. They sit behind the same engine ABI, but they are not part of `esp32sim`.

The core executes the firmware image it is given. It does not compile anything, and it does not know about the schematic: its pins are wired to nets by the layer above.

## 4. Solver

A modified nodal analysis solver. It takes the netlist, stamps each part's model into the system, and solves for node voltages and branch currents at each timestep. MCU pins enter the system as sources or loads on their nets.

- Parts with models today: resistors, capacitors, inductors, diodes, zeners, BJTs, MOSFETs, logic gates, LEDs, motors, H-bridge, optocoupler, level shifter.
- TODO: timestep selection, convergence handling, and how a non-converging circuit is reported.

## 5. Parts library

One folder per part. A part carries its schematic symbol, its pins in datasheet order with their functions, its model for the solver or for the emulator, and its metadata.

- The netlist refers to parts by library id, so the library is the vocabulary of every schematic.
- Metadata is where a part states how faithful its model is. A part whose model is an approximation must say so there. TODO: the exact metadata fields.
- TODO: the scaffold command and the required files in a part folder.

## Boundary with external toolchains

The application does not ship compilers.

- ESP-IDF builds run against the user's own ESP-IDF installation.
- Toolchains and system emulators are invoked as external programs. They are never vendored and never linked against.

Two consequences worth knowing before changing this layer:

1. Licensing. GPL-licensed tools used this way impose no obligations on this codebase. The moment one is linked or vendored, that changes, so the boundary is a licensing boundary as much as an engineering one.
2. Failure modes. A build can fail because of the user's environment, not our code. The application reports the toolchain's own output; it must not guess at a cause it cannot see.

TODO: how the application locates a toolchain, and what it does when it is missing.

## Where to start

| Kind of change | Start here |
| --- | --- |
| Schematic editing, panels, layout, translations | UI |
| A new instrument | UI, plus a read path through the engine ABI |
| A new part | Parts library, plus a model in the solver or the emulator |
| Solver accuracy, new device models | Solver |
| A new MCU or core | Emulator core, then the engine ABI |
| Firmware upload, parsing, build integration | Boundary layer and the ABI |
| Simulation performance | Measure before changing anything: emulator step cost and solver cost separately. TODO: where the timing harness lives |

TODO: add file paths to this table once the directory layout is documented.
