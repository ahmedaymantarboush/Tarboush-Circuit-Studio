# The pad state model, port by port

Opened 2026-12-10. Design note for the pad-state unit: the state each port keeps per pin, what each operation does to it, and therefore what the port prints. Read `docs/notes/port-surface-rule.md` first; this note is the evidence behind that rule.

Sources opened 2026-12-10 through the browser (not from memory): `ports/rp2/machine_pin.c`, `ports/rp2/machine_pwm.c`, `ports/rp2/machine_adc.c`, `ports/esp32/machine_pin.c`, `ports/esp32/machine_pwm.c`, all at MicroPython master, plus the vendored engine's own evidence for which IDF branch is modelled: `docs/evidence/adc-host-2026-10-02/README.md` inside the esp32sim source checkout, which records the bundled IDF libraries as `5.5.4+sha.735507283d`.

## What the engine has today

`pinDrives: Record<string, McuPinDriveState>` in `src/simulation/cPythonRuntime.ts`, one record per pin, fields `mode` (`input` | `output` | `pwm` | `dac`), `digitalHigh`, `pwmDuty`, `dacVoltage`. Written directly in 6 places, through `setGpioState` at 32 call sites, read at 14; the field is touched by six files (cPythonRuntime, simulationEngine, devices/factory, mcuEmulators, stm32/runner, stm32/f1).

It is not a pad state. It is a summary of the last call that ran, and every one of the findings below comes from that: a write sets `mode: 'output'`, a PWM sets `mode: 'pwm'`, a PWM deinit sets `mode: 'input'`, and the print reads `mode`.

## rp2 (Pico, Pico W)

State per pin, as the port keeps it: `funcsel` (`gpio_get_function`), SIO direction (`gpio_is_dir_out`), open-drain flag (`GPIO_IS_OPEN_DRAIN`), pull-up and pull-down pad bits (`gpio_is_pulled_up` / `gpio_is_pulled_down`).

Print (`machine_pin_print`): `Pin(%q, mode=%q` with `self->name`, then the mode word - `OPEN_DRAIN` if the pad is open-drain, else `OUT` if the SIO direction is out, else `IN`, and `ALT` instead of all three when `funcsel != GPIO_FUNC_SIO` - then `, pull=PULL_UP`, `, pull=PULL_DOWN`, or `|PULL_DOWN` appended when both, then `, alt=%u` (function number) or `, alt=%q` (function name) when `funcsel != GPIO_FUNC_SIO`, then `)`.

| operation | what it does to the pad | what the print then says |
| --- | --- | --- |
| `Pin(id)` with no mode | nothing; the pad keeps its power-on function | whatever the pad already is |
| `init(IN)` | `mp_hal_pin_input`: funcsel SIO, direction in | `IN` |
| `init(OUT, value=)` | `gpio_put` the value, then `mp_hal_pin_output` | `OUT` |
| `init(OPEN_DRAIN, value=)` | `mp_hal_pin_open_drain_with_value` | `OPEN_DRAIN` |
| `init(alt=AF)` | `machine_pin_find_alt`, raise if the af is not on the pin | `ALT, alt=<name>` |
| `init(pull=)` | pad pull bits | `pull=PULL_UP` / `pull=PULL_DOWN` |
| `value(1)` / `value(0)` on an ordinary pin | `gpio_put` - latch only, **direction unchanged** | unchanged, `IN` stays `IN` |
| `value(1)` / `value(0)` on an open-drain pin | `gpio_set_dir(1 - value)` - the direction **is** the output state; the open-drain bit is not cleared | `OPEN_DRAIN` either way: the print tests `GPIO_IS_OPEN_DRAIN` before the direction, so it never distinguishes driving from released. The direction is what a wire sees |
| `on()` / `high()` | open-drain: `gpio_set_dir(GPIO_IN)`; otherwise `gpio_set_mask64` | `OPEN_DRAIN` either way: the print tests the open-drain flag before the direction, so the direction is what a wire sees and not what the print says |
| `off()` / `low()` | open-drain: `gpio_set_dir(GPIO_OUT)`; otherwise `gpio_clr_mask64` | `OPEN_DRAIN` either way, for the same reason |
| `toggle()` | open-drain: flip direction; otherwise `gpio_xor_mask64` | `OPEN_DRAIN` either way, for the same reason |
| `PWM(pin)` | `gpio_set_function(gpio, GPIO_FUNC_PWM)` | `ALT` (with `alt=` - not modelled here) |
| `PWM.deinit()` | `pwm_set_enabled(slice, false)` only - **the function stays PWM** | still `ALT` |
| `ADC(pin)` | `adc_gpio_init(pin->id)` - the pad goes to the ADC function | `ALT` |
| `irq(...)` | interrupt only | unchanged |
| `deinit()` | **no such member**: `AttributeError` | - |

## esp32 (all ESP32 kinds; the IDF 5.5 print branch is the one modelled)

State per pin: `oe`, `od`, `ie` (read back as `gpio_io_config` in the print), pull `pu`/`pd`, drive `drv`, and the peripheral function.

Print (`machine_pin_print`, `ESP_IDF_VERSION >= 5.5.0`): `Pin(%u` with the gpio number, then `, mode=Pin.%q` - `OUT` when `oe`, `OPEN_DRAIN` when `od`, else `IN` - then `, pull=Pin.PULL_UP` or `, pull=Pin.PULL_DOWN` when set, then `, drive=Pin.DRIVE_%u` when `drv != GPIO_DRIVE_CAP_2`, then `)`.

| operation | what it does to the pad | what the print then says |
| --- | --- | --- |
| `Pin(id)` with no mode | nothing | whatever the pad already is |
| `init(IN)` | `gpio_set_direction(index, GPIO_MODE_INPUT)` | `IN` |
| `init(OUT)` | `gpio_set_level` when a value was given, then `gpio_set_direction(index, GPIO_MODE_INPUT_OUTPUT)`; on a pin at or past `GPIO_FIRST_NON_OUTPUT` raises `pin can only be input` | `OUT` |
| `init(OPEN_DRAIN)` | same, with `GPIO_MODE_INPUT_OUTPUT_OD` | `OPEN_DRAIN` |
| `init(pull=)`, `init(drive=)` | pull bits / `gpio_set_drive_capability` | `pull=...`, `drive=...` |
| `value(1)` / `value(0)` | `gpio_set_level` - latch only, **`oe` unchanged** | unchanged |
| `on()` / `off()` | `gpio_set_level` | unchanged |
| `toggle()` | `gpio_set_level(index, 1 - mp_hal_pin_read_output(index))` | unchanged |
| `PWM(pin)` | `gpio_set_direction(self->pin, GPIO_MODE_INPUT_OUTPUT)` | `OUT` |
| `PWM.deinit()` | `pwm_deinit(...)`: pauses and deconfigures the LEDC timer and channel, **the pin direction is not reset** | still `OUT` |
| `irq(...)` | interrupt only | unchanged |
| `deinit()` | **no such member**: `AttributeError` | - |

## `init()` on a pin that is already configured

Read from both `init_helper` bodies, because it decides what the pad state has to remember: does an unnamed field get reset or preserved?

| | rp2 | esp32 |
| --- | --- | --- |
| `mode` not given | direction untouched | direction untouched (and `rtc_gpio_deinit` is skipped, since it runs only when a mode is given) |
| `mode` given | `mp_hal_pin_input` / `mp_hal_pin_output` / `mp_hal_pin_open_drain_with_value`, or the alternate function | `esp_rom_gpio_pad_select_gpio` returns the pad to GPIO, then `gpio_set_direction` |
| `pull` not given | **reset to no pull**: "Configure pull (unconditionally because None means no-pull)", `gpio_set_pulls(self->id, 0, 0)` | **preserved**: the default is `-1` and the whole pull block is skipped |
| `pull=None` | no pull (same as not given) | both pulls disabled |
| `value` not given | the latch is untouched | the latch is untouched |
| open-drain bit | `GPIO_DISABLE_OPEN_DRAIN` is called **only** in the alternate-function branch, so `init(IN)` or `init(OUT)` on a pin that was open-drain leaves the bit set - and the print tests open-drain first, so it still says `OPEN_DRAIN` | the direction argument carries the OD bit (`GPIO_MODE_INPUT_OUTPUT_OD`), so `init(OUT)` on an OD pin clears it |
| `drive` not given | - (no drive argument on rp2) | preserved |

So the state cannot be rebuilt from the call: it has to be stored, and `init()` has to write exactly the fields its arguments name, with rp2 clearing the pull and esp32 leaving it.

## Reading a pin reads the pad, not the latch

rp2 `machine_pin_call` returns `gpio_get(self->id)` (SIO `GPIO_IN`, the pad's input value); esp32 returns `gpio_get_level(index)` (the input register). Neither returns the latch. So `p.value()` on an open-drain pad that is driving input answers the external level, set by whatever pulls the line - and a pin whose latch says 1 but whose line is low reads 0.

The model therefore has `padRead(pad, padLevel)`: the solved line wins when there is one; with no wire the pad's own pull decides (`pull-up` 1, `pull-down` 0); with both pulls or neither the pad is floating and the model answers `undefined` so the engine's own floating reading applies rather than an invented level.

## The member surface, compared

| member | rp2 | esp32 | sim today |
| --- | --- | --- | --- |
| `init` | yes | yes | yes (the constructor path) |
| `value` | yes | yes | yes |
| `on` / `off` | yes | yes | yes |
| `low` / `high` | yes | **no** | yes, for every board - on esp32 these must raise `AttributeError` (rule 3) |
| `toggle` | yes | yes | yes, but refuses unless `mode === 'output'` - neither port restricts it |
| `irq` | yes | yes | no: refused as not modelled |
| `deinit` | **no** | **no** | no: refused as not modelled - must raise `AttributeError` on both ports, and the notice-and-zero path goes away (rule 3) |
| class attr `board` | yes | yes | - |
| class attr `cpu` | yes | **no** | - |
| `ALT`, `ALT_*`, `IRQ_*`, `WAKE_*`, `DRIVE_*` constants | `ALT`, `ALT_SPI`... | `IRQ_RISING`, `WAKE_LOW`, `DRIVE_0..3`... | the mode and pull constants only |

## The findings, as rows of this table

| finding | row of the table that decides it |
| --- | --- |
| `fw-mpy-pin-pull-down-not-modelled` | rp2 `init(pull=)` / `pull=PULL_DOWN`; esp32 `init(pull=)` / `pull=Pin.PULL_DOWN` |
| `fw-mpy-pin-open-drain-is-push-pull` | rp2 `value()`/`on()`/`off()`/`toggle()` on an open-drain pin: the direction **is** the state |
| PWM printing `IN` | `PWM(pin)`: rp2 `ALT`, esp32 `OUT` |
| released PWM printing `IN` | `PWM.deinit()`: neither port resets the function. Note for the next reader: "deinit leaving the function set" is `PWM.deinit` and ADC deinit, **not** `Pin.deinit` - neither port has a per-pin deinit |
| ADC on rp2 printing `IN` | `ADC(pin)`: `adc_gpio_init` puts the pad on the ADC function, so `ALT` |
| `value(1)` on an input turning it into an output | `value()`: both ports write a latch, neither writes a direction |

## Not read yet

stm32, samd, esp8266, nRF, AVR, ch32v, tiva: their `machine_pin.c` print functions and their `Pin` tables have not been opened, so those ports keep the engine's old per-pin summary and print `[object Object]` for a Pin instance, with no notice; that is `fw-mpy-pin-instance-repr`, still open. The table above says nothing about them. The per-port work follows this unit, esp8266 first.
