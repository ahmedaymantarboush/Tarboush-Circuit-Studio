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
//   badger-2350: pimoroni/badger2350 board/pins.csv (26 rows), the board definition Pimoroni ships in the product repo.
//     micropython/micropython has no directory for it, which is what an earlier version of this comment said outright.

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

// NUM_BANK0_GPIOS, read 2026-12-12 from the headers the port compiles against instead of inherited from make-pins.py's
// shared comment (that comment is the RP2040 sentence, and the file is built for both platforms). The port's generator
// does not decide the length: ports/rp2/boards/make-pins.py `cpu_table_size()` returns the string "NUM_BANK0_GPIOS", so
// the bound the compiler sees is pico-sdk's macro, and pico-sdk splits it by package.
//   src/rp2040/hardware_regs/include/hardware/platform_defs.h: `#define NUM_BANK0_GPIOS _u(30)`
//   src/rp2350/hardware_regs/include/hardware/platform_defs.h: `#if PICO_RP2350A` -> 30, `#else` -> 48
//   src/rp2_common/hardware_gpio/include/hardware/gpio.h, doc block: "30 user GPIOs in bank 0 in the QFN-60 package
//   (RP2350A), or 48 user GPIOs in the QFN-80 package (RP2350B)".
// MicroPython keeps its own knob in step with the same split: ports/rp2/CMakeLists.txt defaults PICO_NUM_GPIOS to 30 and
// passes it to make-pins.py as --num-gpios, and RPI_PICO2/mpconfigboard.cmake says "To change the gpio count for QFN-80
// # set(PICO_NUM_GPIOS 48)". The Pico 2 is on the 30 side twice over: pico-sdk's own src/boards/include/boards/pico2.h
// sets `PICO_RP2350A 1`, and the MicroPython board leaves PICO_NUM_GPIOS at its default.
const RP2040_BANK0_GPIOS = 30;
const RP2350A_BANK0_GPIOS = 30;

export const CPU_PIN_SETS: Record<string, CpuPinSet> = {
  'rp2040-pico': {
    chipGpioCount: RP2040_BANK0_GPIOS,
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
    chipGpioCount: RP2040_BANK0_GPIOS,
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
    // The only RP2350 board here, and a QFN-60 part: PICO_RP2350A 1 in pico-sdk's pico2.h, so the SDK's
    // NUM_BANK0_GPIOS is 30 and the port's table is 30 long. A QFN-80 (RP2350B) board would be 48 and must not
    // inherit this number; none is modelled (ledger rp2350b-qfn80-range-not-modelled).
    chipGpioCount: RP2350A_BANK0_GPIOS,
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
    chipGpioCount: RP2040_BANK0_GPIOS,
    pins: [
      { gpio: 13, cpuName: 'GPIO13', names: ['LED'], ext: false },
    ],
  },
  'thing-plus-rp2040': {
    chipGpioCount: RP2040_BANK0_GPIOS,
    pins: [
      { gpio: 25, cpuName: 'GPIO25', names: ['LED'], ext: false },
    ],
  },
  'xiao-rp2040': {
    chipGpioCount: RP2040_BANK0_GPIOS,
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
  'badger-2350': {
    // Pimoroni's own board definition, pimoroni/badger2350 board/pins.csv, read 2026-12-12: 26 rows, 25 on bank0 and one
    // external pin. GPIO8, GPIO23, GPIO24, GPIO25 and GPIO29 have no row and are the port's zeroed entries. The board is a
    // QFN-60 RP2350A (board/pimoroni_badger2350.h sets PICO_RP2350A 1), so the table is 30 long like the Pico 2's.
    chipGpioCount: RP2350A_BANK0_GPIOS,
    pins: [
      { gpio: 0, cpuName: 'GPIO0', names: ['CL0'], ext: false },
      { gpio: 1, cpuName: 'GPIO1', names: ['CL1'], ext: false },
      { gpio: 2, cpuName: 'GPIO2', names: ['CL2'], ext: false },
      { gpio: 3, cpuName: 'GPIO3', names: ['CL3'], ext: false },
      { gpio: 4, cpuName: 'GPIO4', names: ['I2C_SDA'], ext: false },
      { gpio: 5, cpuName: 'GPIO5', names: ['I2C_SCL'], ext: false },
      { gpio: 6, cpuName: 'GPIO6', names: ['BUTTON_DOWN'], ext: false },
      { gpio: 7, cpuName: 'GPIO7', names: ['BUTTON_A'], ext: false },
      { gpio: 9, cpuName: 'GPIO9', names: ['BUTTON_B'], ext: false },
      { gpio: 10, cpuName: 'GPIO10', names: ['BUTTON_C'], ext: false },
      { gpio: 11, cpuName: 'GPIO11', names: ['BUTTON_UP'], ext: false },
      { gpio: 12, cpuName: 'GPIO12', names: ['VBUS_DETECT'], ext: false },
      { gpio: 13, cpuName: 'GPIO13', names: ['RTC_ALARM'], ext: false },
      { gpio: 14, cpuName: 'GPIO14', names: ['BUTTON_RESET'], ext: false },
      { gpio: 15, cpuName: 'GPIO15', names: ['BUTTON_INT'], ext: false },
      { gpio: 16, cpuName: 'GPIO16', names: ['INKY_BUSY'], ext: false },
      { gpio: 17, cpuName: 'GPIO17', names: ['INKY_CS'], ext: false },
      { gpio: 18, cpuName: 'GPIO18', names: ['INKY_SCLK'], ext: false },
      { gpio: 19, cpuName: 'GPIO19', names: ['INKY_MOSI'], ext: false },
      { gpio: 20, cpuName: 'GPIO20', names: ['INKY_DC'], ext: false },
      { gpio: 21, cpuName: 'GPIO21', names: ['INKY_RES'], ext: false },
      { gpio: 22, cpuName: 'GPIO22', names: ['BUTTON_HOME'], ext: false },
      { gpio: 26, cpuName: 'GPIO26', names: ['VBAT_SENSE'], ext: false },
      { gpio: 27, cpuName: 'GPIO27', names: ['POWER_EN'], ext: false },
      { gpio: 28, cpuName: 'GPIO28', names: ['SENSE_1V1'], ext: false },
      { gpio: 2, cpuName: 'EXT_GPIO2', names: ['CHARGE_STAT'], ext: true },
    ],
  },
};

export function cpuPinSet(kind: string): CpuPinSet | undefined {
  return CPU_PIN_SETS[kind];
}
