// The chip's pin table per board, as MicroPython builds it from each board's own pins.csv.
//
// The port has one object per cpu pin, and the board names in pins.csv are aliases on that object (tools/boardgen.py,
// parse_board_csv: `pin.add_board_pin_name(...)`). The object's printed name is the cpu name, not the alias:
// ports/rp2/boards/make-pins.py emits `PIN(<n>, GPIO<n>, 0, ...)` and `PIN(<n>, EXT_GPIOn, 1, ...)`, and
// ports/rp2/boards/rp2_prefix.c sets `.name = MP_QSTR_##_name` from that argument. So `print(Pin('LED'))` on a plain
// Pico is `Pin(GPIO25, mode=IN)`, not `Pin(LED, ...)` and not `Pin(GP25, ...)`.
//
// machine_pin_obj_table is NUM_BANK0_GPIOS long and holds only bank0 gpios, indexed by gpio number; an index with no
// pins.csv row stays zero-initialised, which is why a number inside the range can return a pin that is not the one the
// number suggests. Sources read 2026-12-11, from micropython/micropython master:
//   rp2040-pico: ports/rp2/boards/RPI_PICO/pins.csv (28 rows)
//   rp2040-pico-w: ports/rp2/boards/RPI_PICO_W/pins.csv (30 rows)
//   rp2350-pico2: ports/rp2/boards/RPI_PICO2/pins.csv (28 rows)
//   feather-rp2040: ports/rp2/boards/ADAFRUIT_FEATHER_RP2040/pins.csv (1 row)
//   thing-plus-rp2040: ports/rp2/boards/SPARKFUN_THINGPLUS/pins.csv (1 row)
//   xiao-rp2040: ports/rp2/boards/SEEED_XIAO_RP2040/pins.csv (43 rows plus one comment line)
//   badger-2350: no MicroPython board directory exists, so it has no table here and the runtime treats it as unmodelled.

export interface CpuPinDef {
  /** The number machine_pin_obj_table is indexed by. External pins are not in that table and are only reachable by name. */
  gpio: number;
  /** The name the port prints: `GPIO<n>`, or `EXT_GPIOn` for a pin on another chip (the Pico W's wireless chip). */
  cpuName: string;
  /** Every board name in pins.csv that aliases this pin, in file order. */
  names: string[];
  /** True for EXT_GPIOn: the port prints only OUT or IN for these, never a pull or an alt function. */
  ext: boolean;
}

export interface CpuPinSet {
  /** How many bank0 gpios the chip has. A number outside 0..count-1 is ValueError('invalid pin') on the port. */
  chipGpioCount: number;
  pins: CpuPinDef[];
}

/** NUM_BANK0_GPIOS: ports/rp2/boards/make-pins.py, "This is NUM_BANK0_GPIOS. Pin indices are 0 to 29 (inclusive)". */
const RP2_BANK0_GPIOS = 30;

export const CPU_PIN_SETS: Record<string, CpuPinSet> = {
  'rp2040-pico': {
    chipGpioCount: RP2_BANK0_GPIOS,
    pins: [
      { gpio: 0, cpuName: 'GPIO0', names: ['GP0'], ext: false },
      { gpio: 1, cpuName: 'GPIO1', names: ['GP1'], ext: false },
      { gpio: 2, cpuName: 'GPIO2', names: ['GP2'], ext: false },
      { gpio: 3, cpuName: 'GPIO3', names: ['GP3'], ext: false },
      { gpio: 4, cpuName: 'GPIO4', names: ['GP4'], ext: false },
      { gpio: 5, cpuName: 'GPIO5', names: ['GP5'], ext: false },
      { gpio: 6, cpuName: 'GPIO6', names: ['GP6'], ext: false },
      { gpio: 7, cpuName: 'GPIO7', names: ['GP7'], ext: false },
      { gpio: 8, cpuName: 'GPIO8', names: ['GP8'], ext: false },
      { gpio: 9, cpuName: 'GPIO9', names: ['GP9'], ext: false },
      { gpio: 10, cpuName: 'GPIO10', names: ['GP10'], ext: false },
      { gpio: 11, cpuName: 'GPIO11', names: ['GP11'], ext: false },
      { gpio: 12, cpuName: 'GPIO12', names: ['GP12'], ext: false },
      { gpio: 13, cpuName: 'GPIO13', names: ['GP13'], ext: false },
      { gpio: 14, cpuName: 'GPIO14', names: ['GP14'], ext: false },
      { gpio: 15, cpuName: 'GPIO15', names: ['GP15'], ext: false },
      { gpio: 16, cpuName: 'GPIO16', names: ['GP16'], ext: false },
      { gpio: 17, cpuName: 'GPIO17', names: ['GP17'], ext: false },
      { gpio: 18, cpuName: 'GPIO18', names: ['GP18'], ext: false },
      { gpio: 19, cpuName: 'GPIO19', names: ['GP19'], ext: false },
      { gpio: 20, cpuName: 'GPIO20', names: ['GP20'], ext: false },
      { gpio: 21, cpuName: 'GPIO21', names: ['GP21'], ext: false },
      { gpio: 22, cpuName: 'GPIO22', names: ['GP22'], ext: false },
      { gpio: 25, cpuName: 'GPIO25', names: ['GP25', 'LED'], ext: false },
      { gpio: 26, cpuName: 'GPIO26', names: ['GP26'], ext: false },
      { gpio: 27, cpuName: 'GPIO27', names: ['GP27'], ext: false },
      { gpio: 28, cpuName: 'GPIO28', names: ['GP28'], ext: false },
    ],
  },
  'rp2040-pico-w': {
    chipGpioCount: RP2_BANK0_GPIOS,
    pins: [
      { gpio: 0, cpuName: 'GPIO0', names: ['GP0'], ext: false },
      { gpio: 1, cpuName: 'GPIO1', names: ['GP1'], ext: false },
      { gpio: 2, cpuName: 'GPIO2', names: ['GP2'], ext: false },
      { gpio: 3, cpuName: 'GPIO3', names: ['GP3'], ext: false },
      { gpio: 4, cpuName: 'GPIO4', names: ['GP4'], ext: false },
      { gpio: 5, cpuName: 'GPIO5', names: ['GP5'], ext: false },
      { gpio: 6, cpuName: 'GPIO6', names: ['GP6'], ext: false },
      { gpio: 7, cpuName: 'GPIO7', names: ['GP7'], ext: false },
      { gpio: 8, cpuName: 'GPIO8', names: ['GP8'], ext: false },
      { gpio: 9, cpuName: 'GPIO9', names: ['GP9'], ext: false },
      { gpio: 10, cpuName: 'GPIO10', names: ['GP10'], ext: false },
      { gpio: 11, cpuName: 'GPIO11', names: ['GP11'], ext: false },
      { gpio: 12, cpuName: 'GPIO12', names: ['GP12'], ext: false },
      { gpio: 13, cpuName: 'GPIO13', names: ['GP13'], ext: false },
      { gpio: 14, cpuName: 'GPIO14', names: ['GP14'], ext: false },
      { gpio: 15, cpuName: 'GPIO15', names: ['GP15'], ext: false },
      { gpio: 16, cpuName: 'GPIO16', names: ['GP16'], ext: false },
      { gpio: 17, cpuName: 'GPIO17', names: ['GP17'], ext: false },
      { gpio: 18, cpuName: 'GPIO18', names: ['GP18'], ext: false },
      { gpio: 19, cpuName: 'GPIO19', names: ['GP19'], ext: false },
      { gpio: 20, cpuName: 'GPIO20', names: ['GP20'], ext: false },
      { gpio: 21, cpuName: 'GPIO21', names: ['GP21'], ext: false },
      { gpio: 22, cpuName: 'GPIO22', names: ['GP22'], ext: false },
      { gpio: 26, cpuName: 'GPIO26', names: ['GP26'], ext: false },
      { gpio: 27, cpuName: 'GPIO27', names: ['GP27'], ext: false },
      { gpio: 28, cpuName: 'GPIO28', names: ['GP28'], ext: false },
      { gpio: 0, cpuName: 'EXT_GPIO0', names: ['WL_GPIO0', 'LED'], ext: true },
      { gpio: 1, cpuName: 'EXT_GPIO1', names: ['WL_GPIO1'], ext: true },
      { gpio: 2, cpuName: 'EXT_GPIO2', names: ['WL_GPIO2'], ext: true },
    ],
  },
  'rp2350-pico2': {
    chipGpioCount: RP2_BANK0_GPIOS,
    pins: [
      { gpio: 0, cpuName: 'GPIO0', names: ['GP0'], ext: false },
      { gpio: 1, cpuName: 'GPIO1', names: ['GP1'], ext: false },
      { gpio: 2, cpuName: 'GPIO2', names: ['GP2'], ext: false },
      { gpio: 3, cpuName: 'GPIO3', names: ['GP3'], ext: false },
      { gpio: 4, cpuName: 'GPIO4', names: ['GP4'], ext: false },
      { gpio: 5, cpuName: 'GPIO5', names: ['GP5'], ext: false },
      { gpio: 6, cpuName: 'GPIO6', names: ['GP6'], ext: false },
      { gpio: 7, cpuName: 'GPIO7', names: ['GP7'], ext: false },
      { gpio: 8, cpuName: 'GPIO8', names: ['GP8'], ext: false },
      { gpio: 9, cpuName: 'GPIO9', names: ['GP9'], ext: false },
      { gpio: 10, cpuName: 'GPIO10', names: ['GP10'], ext: false },
      { gpio: 11, cpuName: 'GPIO11', names: ['GP11'], ext: false },
      { gpio: 12, cpuName: 'GPIO12', names: ['GP12'], ext: false },
      { gpio: 13, cpuName: 'GPIO13', names: ['GP13'], ext: false },
      { gpio: 14, cpuName: 'GPIO14', names: ['GP14'], ext: false },
      { gpio: 15, cpuName: 'GPIO15', names: ['GP15'], ext: false },
      { gpio: 16, cpuName: 'GPIO16', names: ['GP16'], ext: false },
      { gpio: 17, cpuName: 'GPIO17', names: ['GP17'], ext: false },
      { gpio: 18, cpuName: 'GPIO18', names: ['GP18'], ext: false },
      { gpio: 19, cpuName: 'GPIO19', names: ['GP19'], ext: false },
      { gpio: 20, cpuName: 'GPIO20', names: ['GP20'], ext: false },
      { gpio: 21, cpuName: 'GPIO21', names: ['GP21'], ext: false },
      { gpio: 22, cpuName: 'GPIO22', names: ['GP22'], ext: false },
      { gpio: 25, cpuName: 'GPIO25', names: ['GP25', 'LED'], ext: false },
      { gpio: 26, cpuName: 'GPIO26', names: ['GP26'], ext: false },
      { gpio: 27, cpuName: 'GPIO27', names: ['GP27'], ext: false },
      { gpio: 28, cpuName: 'GPIO28', names: ['GP28'], ext: false },
    ],
  },
  'feather-rp2040': {
    chipGpioCount: RP2_BANK0_GPIOS,
    pins: [
      { gpio: 13, cpuName: 'GPIO13', names: ['LED'], ext: false },
    ],
  },
  'thing-plus-rp2040': {
    chipGpioCount: RP2_BANK0_GPIOS,
    pins: [
      { gpio: 25, cpuName: 'GPIO25', names: ['LED'], ext: false },
    ],
  },
  'xiao-rp2040': {
    chipGpioCount: RP2_BANK0_GPIOS,
    pins: [
      { gpio: 26, cpuName: 'GPIO26', names: ['D0', 'A0'], ext: false },
      { gpio: 27, cpuName: 'GPIO27', names: ['D1', 'A1'], ext: false },
      { gpio: 28, cpuName: 'GPIO28', names: ['D2', 'A2'], ext: false },
      { gpio: 29, cpuName: 'GPIO29', names: ['D3', 'A3'], ext: false },
      { gpio: 6, cpuName: 'GPIO6', names: ['D4', 'SDA'], ext: false },
      { gpio: 7, cpuName: 'GPIO7', names: ['D5', 'SCL'], ext: false },
      { gpio: 0, cpuName: 'GPIO0', names: ['D6'], ext: false },
      { gpio: 1, cpuName: 'GPIO1', names: ['D7'], ext: false },
      { gpio: 2, cpuName: 'GPIO2', names: ['D8'], ext: false },
      { gpio: 4, cpuName: 'GPIO4', names: ['D9'], ext: false },
      { gpio: 3, cpuName: 'GPIO3', names: ['D10'], ext: false },
      { gpio: 11, cpuName: 'GPIO11', names: ['NEOPIXEL_POWER', 'NEO_PWR', 'RGB_EN'], ext: false },
      { gpio: 12, cpuName: 'GPIO12', names: ['NEOPIXEL'], ext: false },
      { gpio: 17, cpuName: 'GPIO17', names: ['LED_R', 'D24'], ext: false },
      { gpio: 16, cpuName: 'GPIO16', names: ['LED_G', 'D23'], ext: false },
      { gpio: 25, cpuName: 'GPIO25', names: ['LED_B', 'LED'], ext: false },
      { gpio: 18, cpuName: 'GPIO18', names: ['D12'], ext: false },
      { gpio: 21, cpuName: 'GPIO21', names: ['D13', 'SCL1'], ext: false },
      { gpio: 20, cpuName: 'GPIO20', names: ['D14', 'SDA1'], ext: false },
      { gpio: 19, cpuName: 'GPIO19', names: ['D15'], ext: false },
      { gpio: 22, cpuName: 'GPIO22', names: ['D16'], ext: false },
      { gpio: 23, cpuName: 'GPIO23', names: ['D17'], ext: false },
      { gpio: 5, cpuName: 'GPIO5', names: ['D19'], ext: false },
      { gpio: 13, cpuName: 'GPIO13', names: ['D20'], ext: false },
      { gpio: 14, cpuName: 'GPIO14', names: ['D21'], ext: false },
      { gpio: 15, cpuName: 'GPIO15', names: ['D22'], ext: false },
      { gpio: 10, cpuName: 'GPIO10', names: ['D25'], ext: false },
      { gpio: 9, cpuName: 'GPIO9', names: ['D26'], ext: false },
      { gpio: 8, cpuName: 'GPIO8', names: ['D27'], ext: false },
      { gpio: 24, cpuName: 'GPIO24', names: ['BAT_EN'], ext: false },
    ],
  },
};

export function cpuPinSet(kind: string): CpuPinSet | undefined {
  return CPU_PIN_SETS[kind];
}
