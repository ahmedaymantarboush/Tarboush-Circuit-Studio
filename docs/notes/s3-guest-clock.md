# ESP32-S3 guest CPU clock: one configured frequency

Track: brief 1 (S3 clock), branch `p0/velxio-idea-1`. Spec-derived only: ESP32-S3 datasheet, ESP32-S3 TRM
(system/clock chapters), and ESP-IDF `components/esp32s3/Kconfig` (prompt "CPU frequency": 80, 160 or 240 MHz,
default 160; the 40 MHz entry is the FPGA build). No code or numbers from any other simulator.

> Current state (checked against `src/simulation/guestClock.ts` on 2026-12-04): the app default for an S3 board is
> `S3_CPU_FREQ_DEFAULT_MHZ`, which equals `S3_ENGINE_CPU_MHZ` = 240 MHz, the rate the pinned engine executes. 160 MHz is
> the ESP-IDF default (`S3_IDF_DEFAULT_CPU_MHZ`) and stays a chip fact, and 80 and 160 are in the choice list but not
> executable on the engine. Every "default 160" and "160 default" line below, and the "saved projects" paragraph,
> describes the earlier state and is out of date on that point; the audit table is kept as history.

## The rule

Each ESP32-S3 board has ONE configured guest CPU frequency. It defaults to 160 MHz (the default ESP-IDF
configuration) and can be set to 240 MHz (the datasheet maximum) or 80 MHz. Every guest timer path reads that one
value. A frequency the chip cannot run is refused, never clamped or rounded: a wrong frequency silently changes
every timer the firmware reads.

The single source is `src/simulation/guestClock.ts`. Everything below reads it or is listed here.

## Where the one frequency lives and flows

- `src/simulation/guestClock.ts` — the chip's choices (80/160/240), the default (160), the maximum (240),
  `resolveGuestCpuMhz` (throws on a value the chip cannot run), `guestCpuHz`, and the exact
  cycles-to-time helpers `cyclesForMs` / `msForCycles`.
- `src/catalog/mcuCatalog.ts` — the six S3 kinds (`esp32-s3`, `esp32-s3-n16r8`, `esp32-s3-cam-n16r8`,
  `xiao-esp32-s3`, `metro-esp32-s3`, `arduino-nano-esp32`) take `clockMhz` from `S3_CPU_FREQ_DEFAULT_MHZ` and their
  "Clock" spec says `160 MHz default (up to 240 MHz)`. `getDefaultSdkConfig` takes `cpuFreqMhz` from
  `guestCpuDefaultMhz(kind)`.
- `src/components/SdkConfigModal.tsx` — the CPU frequency dropdown lists the chip's own choices from
  `guestCpuChoicesMhz(boardDef.kind)`; a stored value outside the list is kept selectable, never silently dropped.
- Engine path: `workerPool.ts` resolves the board's `sdkConfig.cpuFreqMhz` through `resolveGuestCpuMhz` and sends it only for a kind whose tuple lists CPU frequencies (a kind without choices, like the C3 or classic ESP32, never gets the field: the worker entry would refuse it and the board would not start). `workerEntry.ts` checks the value against the kind tuple's own `cpuMhzChoices` (`engineKinds.ts`, sourced from guestClock); `workerCore.ts` builds the runner with it and reports the clock in `ready`; `asyncRunner.ts` validates the reported clock.
- Interpreter path (source interpreter, `cPythonRuntime.ts`): `getCpuFrequencyMhz()`, `ESP.getCpuFreqMHz()` and the ESP-IDF boot banner read the same configured value via `configuredCpuMhz()`, which never throws: a saved value the chip cannot run (a project saved when the modal offered 96 or 400, or a 0) falls back to the chip default with one loud Sim notice, so an old project cannot break engine construction. For a kind guestClock does not describe, a configured value counts only when it is a plausible frequency (finite, 1 to 1000 MHz); anything else falls back to the catalog clock with the same notice. A configured 80 or 240 on an S3 is a real choice and the interpreter runs it as configured.
- Engine construction (`simulationEngine.ts`): a board whose runner cannot be built at all is caught and stopped loudly (one Sim notice, `StoppedBoardRunner`) in every language mode, so a single bad board cannot throw out of `rebuildEngine`.

## Audit: every place that assumed 240 or 16000 for an S3

| Place | Assumption | Disposition |
| --- | --- | --- |
| `mcuCatalog.ts` S3 rows `clockMhz: 240` (6 kinds) | S3 always runs at its maximum | Fixed: 160 (default ESP-IDF config), from guestClock |
| `mcuCatalog.ts` S3 `specs.Clock: '240 MHz'` | same | Fixed: `160 MHz default (up to 240 MHz)` |
| `SdkConfigModal.tsx` option list `[80, 96, 160, 240, 400]` | one list for every chip, including frequencies the S3 cannot run (96, 400) | Fixed: the S3 list comes from guestClock; the generic list remains for other chips |
| `getDefaultSdkConfig` `cpuFreqMhz: board.clockMhz` | default follows the catalog maximum | Fixed: reads `guestCpuDefaultMhz(kind)` first |
| `cPythonRuntime.ts` `getCpuFrequencyMhz` / `ESP.getCpuFreqMHz` returned `boardDef.clockMhz` (240) | frequency is a fixed catalog fact | Fixed: read the configured value (`configuredCpuMhz()`) |
| `cPythonRuntime.ts` ESP-IDF boot banner `cfg?.cpuFreqMhz ?? boardDef.clockMhz` | same | Fixed: reads `configuredCpuMhz()`; the banner now prints the configured clock |
| `pinBridge.ts` / `workerCore.ts` used `emu.hz` directly for step/UART/emuMs math | the engine's own rate IS the guest clock, invisibly | Fixed: the runner has one explicit `clockHz` (the configured guest frequency); a configured frequency that is not the engine's rate is refused loudly |
| `LandingPage.tsx` hero sample serial log `@ 240 MHz` | sample of the boot banner | Fixed to 160 to match what the sim now prints by default |
| `mcuEmulators.ts:83` `cyclesPerMs = 16000` | 16 MHz AVR field initializer, overwritten in the constructor from `boardDef.clockMhz * 1000` | Reviewed: AVR-only class, never an S3 path; not changed |
| `DocsPage.tsx:35` "(80/160/240 MHz)" | doc text | Already correct; unchanged |
| Interpreter `delay` / `millis` / `micros` / task tick | ms-based (`simTimeMs`), no frequency constant; `micros()` rounds `simTimeMs * 1000` | Reviewed: no clock constant to fix; micros resolution stays 1 ms (unchanged behavior) |
| Engine-internal timers, LEDC, I2C timing | run at the engine's own `esp32sim_cpu_hz`, not the configured frequency | Known gap, ledger row `clock-engine-rate-fixed` |

Adjacent finding (out of scope, not changed): `arduino-nano-esp32` is an S3, but `getDefaultSdkConfig` maps its
`target` by substring and `nano-esp32` contains no `s3`, so it gets `esp32` instead of `esp32s3`. The frequency path
does not depend on `target`, so the clock work is unaffected.

Adjacent observation (out of scope, not changed): the classic ESP32 and ESP32-S2 catalog rows also carry
`clockMhz: 240`; ESP-IDF's default for those chips is likewise 160 MHz. The brief is scoped to the S3. For those
kinds a configured sdkConfig value still flows to `getCpuFrequencyMhz()` when it is a plausible frequency (1 to
1000 MHz), including values those chips cannot run (96, 400): there is no per-chip list for them yet.

Saved projects: a project saved before this change carries `cpuFreqMhz: 240` from the old S3 default. The
interpreter runs it as a valid choice; on the engine path that board stops loudly (the engine cannot run at 240)
until the user sets 160 MHz in sdkconfig. There is no migration, because a stored 240 cannot be told apart from a
240 the user chose on purpose (ledger `clock-engine-rate-fixed`).

## Design decision: a configured clock must equal the engine rate

The esp32sim engine converts its own cycles to time with its own `esp32sim_cpu_hz` (its timers, LEDC and the rest
all run at that rate), and the engine build cannot run the CPU at another frequency. So the runner takes the
configured guest frequency as `clockHz` and REFUSES to start when it differs from the engine's rate
(`Esp32Runner` constructor, and the worker reports the failure instead of `ready`). A board configured to 240 MHz
is stopped loudly rather than silently timed wrong — the repo rule is a real simulation or a stopped board, never
a silent pretend run. The ledger row `clock-engine-rate-fixed` tracks the engine side: an engine build with a
settable CPU frequency would let a 240 MHz configuration actually run.

## Tests

`src/__tests__/s3GuestClock.test.ts`: the default and choices for all six S3 kinds; refusal of 96/400/NaN; a guest
delay of N ms advancing exactly `hz*N/1000` cycles at 160 and 240 MHz with integer carry exact under arbitrary
chunking; the runner and worker refusing a configured clock that is not the engine rate; the worker entry refusing
an out-of-list frequency; the catalog Clock text and `getDefaultSdkConfig` reading the one source; the factory
sending no `cpuMhz` for a C3 or classic ESP32 with a saved sdkConfig (the worker gate accepts them); and a saved
96/400/0 on an S3 falling back to the 160 MHz default with a loud notice in both Arduino and ESP-IDF mode instead of
breaking engine construction.

## Update (p0/s3-clock-mismatch-gap-r2): the app default is the engine rate, not the ESP-IDF default

Everything above that says the S3 defaults to 160 MHz is superseded. The pinned esp32sim engine executes an S3 at 240 MHz only
and refuses any other rate, so a board configured at the ESP-IDF default of 160 stopped. `S3_CPU_FREQ_DEFAULT_MHZ` in
`guestClock.ts` is now the engine rate (240) and is the one constant that the engine row, `guestCpuDefaultMhz`,
`resolveGuestCpuMhz`, `getDefaultSdkConfig`, the catalog `clockMhz` and `specs.Clock`, the label drawn on the board
(`boardCpuLabelMhz`) and the landing-page sample banner derive from. The ESP-IDF default stays recorded as
`S3_IDF_DEFAULT_CPU_MHZ` (160) because it is a chip fact. 80 and 160 remain in the choice list, marked unsupported by this
engine with the reason shown (docs/notes/s3-clock-mismatch.md). The board label on the canvas shows the board's own configured
rate (saved or default), so a project saved at 160 shows 160 and stops with the runner's reason.
