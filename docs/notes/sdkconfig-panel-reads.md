# The sdkconfig panel: four options reach the engine, five say they do not

The ESP-IDF sdkconfig panel (`src/components/SdkConfigModal.tsx`) offers nine options. Four of them are read by something
outside the panel; the other five had no consumer anywhere in `src` outside the panel itself, the type and the default, so
they changed nothing and said nothing. This note records which is which, what the panel now says about it, and what the
test holds.

## Read by the engine

| Option | Field | Consumer |
| --- | --- | --- |
| CPU Frequency | `cpuFreqMhz` | `src/simulation/esp32sim/workerPool.ts` sends it to a kind whose row lists CPU choices; `src/simulation/cPythonRuntime.ts` reads it for the guest clock |
| PSRAM | `psramEnabled` | `src/simulation/esp32sim/workerPool.ts` sends `psramMb` 0 when a saved project has it off |
| Flash Size | `flashSizeMb` | `src/simulation/cPythonRuntime.ts` sizes the guest flash and prints it in the ESP-IDF boot banner |
| IDF Target Chip | `target` | printed in the ESP-ROM boot banner by `src/simulation/cPythonRuntime.ts`; it follows the board's kind and is read-only in the panel |

## Not read, and now saying so

| Option | Field | What the panel says |
| --- | --- | --- |
| FreeRTOS Tick Rate | `freeRtosHz` | the engine's tick count is its own clock, one tick per simulated millisecond |
| ESP_LOG Verbosity | `logLevel` | the simulator prints the sketch's `ESP_LOG` calls as they run, and an Arduino build sets its own level (`CORE_DEBUG_LEVEL`) |
| Wi-Fi | `wifiEnabled` | the engine models Wi-Fi whenever the sketch starts it |
| BLE | `bleEnabled` | the engine models BLE whenever the sketch starts it |
| Main Task Stack | `stackSizeBytes` | the engine does not model per-task stack sizes |

The values still save with the project. A project carries its sdkconfig the way a repository carries a menuconfig file, and
dropping a saved value would be a silent change to the user's project. What changed is that no control reads like an effect
it does not have.

## How it is held

`src/__tests__/sdkConfigHonesty.test.tsx` renders the panel for an S3 board and for a board with no engine row, saves the
config through the panel's own button, and compares the saved keys with the hooks the panel carries: `data-sdk-read` on a
control the engine reads, `data-sdk-notread` on the note beside a control it does not. That only says what the panel shows,
so `src/__tests__/sdkPsramClaim.test.ts` walks the tree and pins the exact file set that reads each field, plus two
behavioural cases: the ESP-IDF banner prints the configured flash size and the monitor's flash region follows it. A field in neither fails the test, so
an option added without a consumer cannot ship as a control that looks live. Each not-read note is compared as a whole
sentence, so weakening one fails rather than passing on a word.

Four mutations were run against it and each failed: dropping the `flashSizeMb` read hook, dropping the `freeRtosHz` note,
changing one word of a sentence, and adding a tenth field to `EspSdkConfig` and its default with no hook.

## What is not claimed

This is not a menuconfig: nothing here is compiled. The engine runs firmware images and simulates peripherals, and an
Arduino build through `arduino-cli` sets its own log level. If the product gains an ESP-IDF compile path, the honest line
becomes a real gate: Wi-Fi and BLE could refuse `esp_wifi_init` when the project has them off, and the log level could
filter `ESP_LOG` output. Until then the line is the fix. Gap: `docs/ledgers/known-gaps.json` `sdkconfig-options-not-read`.
