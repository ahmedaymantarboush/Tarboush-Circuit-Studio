# Validation card: the rp2 chip pin table (machine.Pin resolution and repr)

This is a bus-level card for the machine.Pin model on rp2 boards, not a card for one catalog part. It lives in boards/
because the catalog audit pairs every card in docs/validation/ with a component kind.

## Part

- Boards covered: `rp2040-pico`, `rp2040-pico-w`, `rp2350-pico2`, `feather-rp2040`, `thing-plus-rp2040`,
  `xiao-rp2040`. `badger-2350` has no MicroPython board directory and is not covered.
- Data lives in `src/catalog/cpuPinSets.ts`, one entry per board, generated from that board's own pins.csv.

## Accuracy label

`generic-model`

## Sources

All read from `micropython/micropython` master on 2026-12-11:

- `ports/rp2/machine_pin.c`, `machine_pin_find`: a string is looked up in the board pins and then the cpu pins, else
  `ValueError('unknown named pin "%s"')`; an int is accepted when `0 <= wanted_pin && wanted_pin <
  MP_ARRAY_SIZE(machine_pin_obj_table)` and returns `&machine_pin_obj_table[wanted_pin]`, else
  `ValueError('invalid pin')`.
- `ports/rp2/machine_pin.h`: `extern const machine_pin_obj_t machine_pin_obj_table[NUM_BANK0_GPIOS];`
- `ports/rp2/boards/make-pins.py`: "This is NUM_BANK0_GPIOS. Pin indices are 0 to 29 (inclusive)"; `definition()` emits
  `PIN(<n>, GPIO<n>, 0, ...)` and `PIN(<n>, EXT_GPIOn, 1, 0, NULL)`.
- `ports/rp2/boards/rp2_prefix.c`: `#define PIN(_id, _name, _is_ext, _af_num, _af_list) { ... .name = MP_QSTR_##_name,`.
- `tools/boardgen.py`: `parse_board_csv` creates one pin per cpu name and adds each pins.csv name as an alias
  (`pin.add_board_pin_name(...)`); `NumericPinGenerator.print_cpu_table` emits `[n] = <definition>` per available pin, so
  an index with no row stays zero-initialised.
- pins.csv files, row counts as read: RPI_PICO 28, RPI_PICO_W 30, RPI_PICO2 28, ADAFRUIT_FEATHER_RP2040 1,
  SPARKFUN_THINGPLUS 1, SEEED_XIAO_RP2040 43 plus one comment line.

## Model

- One object per cpu pin, carrying every board alias from pins.csv (`src/catalog/cpuPinSets.ts`).
- A name resolves through those aliases; the printed name is the cpu name (`GPIO<n>`), never the alias. An external pin
  prints `EXT_GPIOn` and, as the port's is_ext branch does, only `mode=OUT` or `mode=IN` with no pull and no alt.
- A number resolves against `chipGpioCount` (30). Outside it: `ValueError('invalid pin')`. Inside it with no row in the
  board's table: the port's zeroed entry, which acts on GPIO0 and has no name, printed as `Pin(, mode=...)`. We model
  that and add a Sim notice of our own, because the port is silent.
- A name the board does not have: `ValueError('unknown named pin "<name>"')`.

## Test cases

- `src/__tests__/mpyPin.test.ts`: names resolve through aliases to one object (`Pin('GP25')` and `Pin('LED')` on a plain
  Pico are both `Pin(GPIO25, mode=IN)`; `D0` and `A0` on the XIAO are both `Pin(GPIO26, mode=IN)`; the Feather's `LED`
  and `Pin(13)` are both `Pin(GPIO13, mode=IN)`); `Pin(30)` and `Pin(99)` are invalid pin; `Pin('GP25')` on a Pico W is
  unknown named pin; `Pin(25)` on a Pico W is the zeroed entry with our notice; the Pico W's `LED` and `WL_GPIO0` both
  print `Pin(EXT_GPIO0, ...)`.
- Mutants, measured: dropping the chip range check reddens the range case only; printing the typed alias instead of the
  cpu name reddens the three cpu-name cases; refusing the zeroed entry reddens the zeroed case only.

## Known limits

- `badger-2350` has no table: MicroPython ships no Pimoroni Badger 2350 board, so there is no pins.csv to read. It stays
  unmodelled and the ledger says so.
- The chip range is the port's `NUM_BANK0_GPIOS`, taken as 30 from make-pins.py's comment for both RP2040 and RP2350;
  the RP2350's own SDK value was not read.
- esp32 boards keep their previous behaviour: their port refuses differently and their pin tables were not read.

## Status

draft, reviewer: pending, date: 2026-12-11
