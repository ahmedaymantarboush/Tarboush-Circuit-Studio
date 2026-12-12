// MicroPython's machine module beyond Pin/PWM/ADC: the honest value where this simulator has one, a named notice everywhere else.
// Measured 2026-12-09 on rp2040-pico-w and rp2040-pico before this branch: machine.freq(), machine.unique_id() and
// machine.reset_cause() each printed 0 with NOTHING on the Sim bus, so a program could read a 0 Hz CPU as a fact.
// The clock the board prints: docs.micropython.org/en/latest/rp2/quickref.html, machine.freq(), "The default at boot time is
// 125 MHz", and ports/rp2/clocks_extra.c, "CLK SYS = PLL SYS (usually) 125MHz / 1 = 125MHz". 133 MHz is the Pico's datasheet
// headline (and this app's catalog clock), not what MicroPython reports.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const PICO_W = 'rp2040-pico-w';
const PICO = 'rp2040-pico';

function run(kind: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'machine', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim')
    .map((x) => `${String(x.summary)} ${String(x.detail ?? '')}`);
  return { out, notices };
}

describe('machine.freq() answers what the board prints', () => {
  it('both Pico boards print 125000000, MicroPython rp2\'s boot clock, with no notice', () => {
    for (const board of [PICO_W, PICO]) {
      const r = run(board, 'import machine\nprint(machine.freq())');
      expect(r.out, board).toEqual(['125000000']);
      expect(r.notices, board).toEqual([]);
    }
  });

  it('machine.freq(125000000) is a no-op on a board already at that clock, as on hardware', () => {
    const r = run(PICO_W, 'import machine\nmachine.freq(125000000)\nprint(machine.freq())');
    expect(r.out).toEqual(['125000000']);
    expect(r.notices).toEqual([]);
  });

  it('setting another clock is loud, and says the board did not move', () => {
    const r = run(PICO_W, 'import machine\nmachine.freq(200000000)\nprint(machine.freq())');
    expect(r.out).toEqual(['125000000']);
    expect(r.notices.join('|')).toMatch(/machine\.freq\(200000000\): changing the CPU frequency is not modelled, the board stays at 125000000 Hz/);
  });

  it('a board whose MicroPython boot clock is not verified says so instead of printing a number', () => {
    const r = run('esp32-s3', 'import machine\nprint(machine.freq())');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/machine\.freq\(\): this board's MicroPython clock is not verified, so it returned 0/);
  });
});

describe('the rest of the module: a value or a named notice, never a silent 0', () => {
  it('machine.idle() does nothing and returns None, silently, as on hardware', () => {
    const r = run(PICO_W, 'import machine\nfor i in range(2):\n    machine.idle()\nprint("after")\nprint(machine.idle())');
    expect(r.out).toEqual(['after', 'None']);
    expect(r.notices).toEqual([]);
  });

  it('every function this simulator does not model is loud and names itself', () => {
    for (const call of ['machine.reset()', 'machine.soft_reset()', 'machine.bootloader()', 'machine.reset_cause()',
      'machine.unique_id()', 'machine.lightsleep(100)', 'machine.deepsleep(100)', 'machine.disable_irq()',
      'machine.enable_irq(0)', 'machine.time_pulse_us(2, 1, 1000)', 'machine.bitstream(2, 0, b"\\x00")', 'machine.mem32(0x20000000)']) {
      const name = call.slice(0, call.indexOf('('));
      const r = run(PICO_W, `import machine\n${call}\nprint("after")`);
      expect(r.out, `${call} still runs the next statement`).toEqual(['after']);
      expect(r.notices.length, `${call} is loud`).toBeGreaterThan(0);
      expect(r.notices.join('|'), `${call} names itself`).toContain(`${name}()`);
      expect(r.notices.join('|'), `${call} says it was not modelled`).toMatch(/not modelled/);
    }
  });

  it('a class this simulator does not model says nothing was created', () => {
    // machine.SPI and machine.SoftSPI are modelled now (mpySpi.test.ts), so they are not in this list: a class that creates
    // a working object here would make this case pass for the wrong reason.
    for (const call of ['machine.Timer(0)', 'machine.UART(0)', 'machine.I2C(0)', 'machine.WDT()',
      'machine.Signal(2)', 'machine.RTC()']) {
      const cls = call.slice(0, call.indexOf('('));
      const r = run(PICO_W, `import machine\n${call}\nprint("after")`);
      expect(r.out, call).toEqual(['after']);
      expect(r.notices.join('|'), call).toContain(`${cls}: not modelled, nothing was created`);
    }
  });

  it('machine.SPI and machine.SoftSPI are objects now, and a bus with no pads says so on a transfer', () => {
    for (const call of ['machine.SPI(0)', 'machine.SoftSPI()']) {
      const r = run(PICO_W, `import machine\nspi = ${call}\nprint(spi)\nspi.write(b"\\x01")`);
      expect(r.out, call).toEqual(['<SPI object at 0x20000000>']);
      expect(r.notices.join('|'), call).toMatch(/was created without both sck and mosi/);
    }
  });

  it('machine.unique_id() names the bytes value it cannot return', () => {
    const r = run(PICO, 'import machine\nprint(machine.unique_id())');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/unique_id\(\).*bytes object/);
  });

  it('the reset causes are the port\'s numbers on every board of that port, not 0', () => {
    // The port is a property of the chip, not of the kind string: gating on kind.startsWith('rp2') covered the three Picos and
    // left xiao-rp2040, feather-rp2040, thing-plus-rp2040 and the Badger 2350 printing 0 and 0 with nothing on the bus, where
    // the same rp2 port prints 1 and 3. Every ESP32 board is the esp32 port, which publishes the same two numbers
    // (ports/esp32/modmachine.c:82-84, read 2026-12-09). The list is derived from the catalog so a new board on either port is
    // covered without editing this case.
    const onPort = MCU_CATALOG.filter((b) => b.supportedLanguages.includes('micropython') &&
      (/^RP(2040|2350)/.test(b.cpu) || ((b.family === 'esp-xtensa' || b.family === 'esp-riscv') && !/esp8266|wemos-d1/.test(b.kind))));
    expect(onPort.length, 'the catalog still lists the boards this case covers').toBe(27);
    for (const b of onPort) {
      const r = run(b.kind, 'import machine\nprint(machine.PWRON_RESET)\nprint(machine.WDT_RESET)');
      expect(r.out, b.kind).toEqual(['1', '3']);
      expect(r.notices, b.kind).toEqual([]);
    }
    // Off those two ports the numbers are still 0 and the row records it: the samd port has not been read.
    expect(run('xiao-samd21', 'import machine\nprint(machine.PWRON_RESET)\nprint(machine.WDT_RESET)').out).toEqual(['0', '0']);
  });

  it('Pin, PWM and ADC still work: the survey did not take the modelled members with it', () => {
    const r = run(PICO_W, 'from machine import Pin, PWM\np = Pin(2, Pin.OUT)\np.value(1)\nprint(p.value())\nprint(Pin.OUT)');
    expect(r.out).toEqual(['1', '1']);
    expect(r.notices).toEqual([]);
  });
});

// PI-P3: a member read is a value or a named notice, never a silent 0.
// Measured on develop 28934bd87 before this branch, rp2040-pico-w and esp32-s3: `print(machine.freq)`, `print(machine.Pin)`,
// `print(machine.reset_cause)` and `print(machine.nosuch)` each printed 0 with NOTHING on the Sim bus, and
// `print(machine.Pin.OUT)` printed 0 where Pin.OUT is 1, so `machine.Pin(25, machine.Pin.OUT)` set the pin up as an input.
// The direct form is the one a person types and the one the probe found silent, so it is the shape these tests press.
describe('a machine member read: the value it produced, or a notice that names the read', () => {
  it('print(machine.freq) prints the 0 it produced and names the read, on a Pico W and an ESP32-S3', () => {
    for (const board of [PICO_W, 'esp32-s3']) {
      const r = run(board, 'import machine\nprint(machine.freq)');
      expect(r.out, board).toEqual(['0']);
      expect(r.notices.join('|'), board).toMatch(/machine\.freq: reading it returned 0/);
      // it names the read, not a call the program never made
      expect(r.notices.join('|'), board).not.toMatch(/machine\.freq\(\): reading/);
    }
  });

  it('a receiver held in a variable reads the same way', () => {
    const r = run(PICO_W, 'import machine\nm = machine\nprint(m.freq)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/machine\.freq: reading it returned 0/);
  });

  it('it fires only when the read happens: machine.freq() on a Pico W is still silent and prints the clock', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.freq())');
    expect(r.out).toEqual(['125000000']);
    expect(r.notices).toEqual([]);
  });

  it('machine.Pin.OUT is 1, the value Pin() is configured with, not a silent 0 (IN)', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.Pin.OUT, machine.Pin.IN, machine.Pin.PULL_UP)');
    expect(r.out).toEqual(['1 0 1']);
    expect(r.notices).toEqual([]);
  });

  it('a member that does not exist names itself instead of folding to 0', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.nosuch)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/machine\.nosuch: reading it returned 0/);
  });

  it('the constants the module does carry are still silent values', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.PWRON_RESET)');
    expect(r.out).toEqual(['1']);
    expect(r.notices).toEqual([]);
  });
});

// The same shape on every module namespace the simulator binds, not just machine: measured on the branch that added the
// machine arm, `print(network.WLAN)`, `print(network.nosuch)`, `print(time.sleep)` and `print(esp.flash_size)` each printed 0
// with nothing on the Sim bus, and `print(os.uname)` printed 0 under a notice that never named the read.
describe('the other module namespaces: a member read names itself too', () => {
  const cases: Array<[string, string, string]> = [
    ['network.WLAN', PICO_W, 'import network\nprint(network.WLAN)'],
    ['network.nosuch', PICO_W, 'import network\nprint(network.nosuch)'],
    ['time.sleep', PICO_W, 'import time\nprint(time.sleep)'],
    ['esp.flash_size', 'esp32', 'import esp\nprint(esp.flash_size)'],
  ];
  it('each read prints the 0 it produced and names itself', () => {
    for (const [name, board, body] of cases) {
      const r = run(board, body);
      expect(r.out, name).toEqual(['0']);
      expect(r.notices.join('|'), name).toContain(`${name}: reading it returned 0`);
    }
  });

  it('the values those modules do carry are still silent: network.STA_IF is 0 and AP_IF is 1', () => {
    const r = run(PICO_W, 'import network\nprint(network.STA_IF, network.AP_IF)');
    expect(r.out).toEqual(['0 1']);
    expect(r.notices).toEqual([]);
  });

  it('the call forms are still silent: time.sleep(0.01) waits and prints nothing', () => {
    const r = run(PICO_W, 'import time\nprint("a")\ntime.sleep(0.01)\nprint("b")');
    expect(r.out).toEqual(['a', 'b']);
    expect(r.notices).toEqual([]);
  });

  it('a module the simulator does not model at all names the read in its notice', () => {
    const r = run(PICO_W, 'import os\nprint(os.uname)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toContain('uname: reading it returned 0');
  });
});

// machine.Pin's numbers are the port's own (reviewer B, block on 2c9f1d599): one table served rp2 and esp32, and on esp32
// five of the seven were wrong with two swapped, silently. The values below are the ports' own, opened 2026-12-09: rp2 modes
// from the MACHINE_PIN_MODE_* enum in ports/rp2/machine_pin.h, rp2 pulls from the GPIO_PULL_UP/GPIO_PULL_DOWN defines in
// ports/rp2/machine_pin.c, rp2 irq from pico-sdk hardware/gpio.h:196-197, esp32 modes from the globals table at
// ports/esp32/machine_pin.c:432-434 and esp32 pulls from the defines at :54-55. The esp32 case is the one that would have
// caught the old table.
describe('machine.Pin constants are the port\'s, not one table for the catalog', () => {
  it('an ESP32-S3 prints its own numbers: OUT 3, IN 1, PULL_UP 2', () => {
    const r = run('esp32-s3', 'import machine\nprint(machine.Pin.OUT, machine.Pin.IN, machine.Pin.PULL_UP)');
    expect(r.out).toEqual(['3 1 2']);
    expect(r.notices).toEqual([]);
  });

  it('an ESP32 prints the same numbers', () => {
    const r = run('esp32', 'import machine\nprint(machine.Pin.OUT, machine.Pin.IN, machine.Pin.OPEN_DRAIN, machine.Pin.PULL_DOWN)');
    expect(r.out).toEqual(['3 1 7 1']);
    expect(r.notices).toEqual([]);
  });

  it('a Pico prints the rp2 numbers, including the irq pair the old table had wrong', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.Pin.IRQ_RISING, machine.Pin.IRQ_FALLING)');
    expect(r.out).toEqual(['8 4']);
    expect(r.notices).toEqual([]);
  });

  it('Pin() still configures an output from the port OUT value on both ports', () => {
    for (const [board, out] of [[PICO_W, '1'], ['esp32-s3', '3']] as const) {
      // Pin 15, not 25: the Pico W's pins.csv has no GPIO25 row, so 25 is the port's zeroed entry now (its own case lives
      // in mpyPin.test.ts) and this case is about the OUT constant, not about the gap.
      const r = run(board, `import machine\nprint(machine.Pin.OUT)\np = machine.Pin(15, machine.Pin.OUT)\np.value(1)\nprint(p.value())`);
      expect(r.out, board).toEqual([out, '1']);
      expect(r.notices, board).toEqual([]);
    }
  });
});

describe('a nested read names the whole path', () => {
  it('print(os.path.join) names os.path.join, not os.join', () => {
    const r = run(PICO_W, 'import os\nprint(os.path.join)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toContain('os.path.join: reading it returned 0');
  });
});

// The reprs MicroPython prints, taken from the interpreter's own print code rather than from what looks right, all read
// 2026-12-09/10: py/objmodule.c module_print prints "<module '%s'>" ("<module '%s' from '%s'>" only when the module has
// __file__, which a firmware module does not); py/objtype.c prints "<class '%q'>". Before this, print(machine) printed
// [object Object] with nothing on the Sim bus (row fw-mpy-print-of-a-module-object-shows-js-repr).
describe('printing a module or a class prints what a board prints', () => {
  it('print(machine) is <module machine> on a Pico W and an ESP32-S3', () => {
    for (const board of [PICO_W, 'esp32-s3']) {
      const r = run(board, 'import machine\nprint(machine)');
      expect(r.out, board).toEqual(["<module 'machine'>"]);
      expect(r.notices, board).toEqual([]);
    }
  });

  it('print(machine.Pin) is the class repr', () => {
    for (const board of [PICO_W, 'esp32-s3']) {
      const r = run(board, 'import machine\nprint(machine.Pin)');
      expect(r.out, board).toEqual(["<class 'Pin'>"]);
      expect(r.notices, board).toEqual([]);
    }
  });

  it('print(network) and print(time) are their module reprs', () => {
    const r = run(PICO_W, 'import network\nimport time\nprint(network)\nprint(time)');
    expect(r.out).toEqual(["<module 'network'>", "<module 'time'>"]);
    expect(r.notices).toEqual([]);
  });

  it('an f-string and a list show the same repr, not the JS one', () => {
    const r = run(PICO_W, 'import machine\nprint(f"{machine}")\nprint([machine])');
    expect(r.out).toEqual(["<module 'machine'>", "[<module 'machine'>]"]);
    expect(r.notices).toEqual([]);
  });
});

// The repr lives in a WeakMap, not on the object, so no member name can read it back. Reviewer B, block 1 on 52c22917b:
// with the markers as own properties, print(machine.__pyRepr) printed () => "<module 'machine'>" with nothing on the Sim
// bus, where develop said the member was not modelled and returned 0.
describe('the repr of a module or a class cannot be read back as a member', () => {
  const UNMODELLED = /reading it returned 0; the simulator does not model that member as a value/;
  it('machine.__pyRepr answers like any name the module does not carry: 0 and a notice', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.__pyRepr)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(UNMODELLED);
  });
  it('machine.__mpyNativeRepr answers the same way, so no marker name leaks the repr', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.__mpyNativeRepr)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(UNMODELLED);
  });
  it('a name the module does not carry answers identically, which is the rule the marker names follow', () => {
    const r = run(PICO_W, 'import machine\nprint(machine.__nope)');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(UNMODELLED);
  });
  it('the repr itself still prints on both boards', () => {
    for (const board of [PICO_W, 'esp32-s3-devkitc-1']) {
      const r = run(board, 'import machine\nprint(machine)\nprint(machine.Pin)');
      expect(r.out, board).toEqual(["<module 'machine'>", "<class 'Pin'>"]);
      expect(r.notices, board).toEqual([]);
    }
  });
});

// The same repr spelled three ways: repr(), str() and the %s format all print what the board prints for a module and a
// class. Before this each of the three printed an empty line under its own "not modelled" notice (measured 2026-12-10 on
// 52c22917b, rp2040-pico-w). format() is NOT here: the engine has no format builtin at all, which is its own row.
describe('repr(), str() and %s print a module and a class as the board does', () => {
  it('repr and str of a module and of a class', () => {
    for (const board of [PICO_W, 'esp32-s3-devkitc-1']) {
      const r = run(board, 'import machine\nprint(repr(machine))\nprint(str(machine))\nprint(repr(machine.Pin))\nprint(str(machine.Pin))');
      expect(r.out, board).toEqual(["<module 'machine'>", "<module 'machine'>", "<class 'Pin'>", "<class 'Pin'>"]);
      expect(r.notices, board).toEqual([]);
    }
  });
  it('the percent-s format of a module', () => {
    const r = run(PICO_W, 'import machine\nprint("%s" % machine)\nprint("%s" % machine.Pin)');
    expect(r.out).toEqual(["<module 'machine'>", "<class 'Pin'>"]);
    expect(r.notices).toEqual([]);
  });
});
