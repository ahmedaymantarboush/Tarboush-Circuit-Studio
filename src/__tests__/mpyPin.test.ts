// MicroPython machine.Pin / PWM / ADC behaviour. Port constant values and ADC scaling are UNVERIFIED (docs not opened); the behaviour tested is the documented method contract.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
import { SourceFirmwareRuntime } from '../simulation/cPythonRuntime';

function run(kind: string, body: string, extra: any = {}) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Pin check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin, PWM, ADC\nimport time\n${body}\n` }] }, components: [], wires: [], ...extra } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices, led: (e.getTelemetry() as any).boardLeds?.b as boolean | undefined };
}
const S3 = 'esp32-s3';

describe('machine.Pin', () => {
  it('toggle() flips an output pin each call', () => {
    expect(run(S3, 'p = Pin(2, Pin.OUT)\np.value(1)\nprint(p.value())\np.toggle()\nprint(p.value())\np.toggle()\nprint(p.value())')).toMatchObject({ out: ['1', '0', '1'], notices: [] });
  });
  it('toggle() from the low start state goes high', () => {
    expect(run(S3, 'p = Pin(2, Pin.OUT)\np.toggle()\nprint(p.value())').out).toEqual(['1']);
  });
  it("Pin('LED') toggle() blinks the Pico on-board LED", () => {
    expect(run('rp2040-pico', "led = Pin('LED', Pin.OUT)\nled.toggle()\nprint(led.value())").led).toBe(true);
    expect(run('rp2040-pico', "led = Pin('LED', Pin.OUT)\nled.toggle()\nled.toggle()\nprint(led.value())").led).toBe(false);
  });
  it('toggle() on a pin that is not an output says so and changes nothing', () => {
    const r = run(S3, 'p = Pin(4, Pin.IN)\np.toggle()\nprint(p.value())');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/Pin\.toggle\(\): the simulator did not model this fully/);
  });
  it('toggle() on a Pin made without a mode says so', () => {
    expect(run(S3, 'p = Pin(4)\np.toggle()\nprint(p.value())').notices.join('|')).toMatch(/Pin\.toggle/);
  });
  it('Pin.OUT is the output mode, the port\'s own number (it used to evaluate to 0, the input mode)', () => {
    // esp32's modmachine.c: IN 1, OUT 3. rp2's: IN 0, OUT 1. This case used to pin 1 and 0 on an S3, which was the rp2
    // numbers on an esp32 board and silently wrong (reviewer B, block on 2c9f1d599).
    expect(run(S3, 'print(Pin.OUT)\nprint(Pin.IN)').out).toEqual(['3', '1']);
    expect(run('rp2040-pico-w', 'print(Pin.OUT)\nprint(Pin.IN)').out).toEqual(['1', '0']);
  });
  it('value() reads back what an output pin drives, including on()/off()', () => {
    expect(run(S3, 'p = Pin(2, Pin.OUT)\np.on()\nprint(p.value())\np.off()\nprint(p.value())').out).toEqual(['1', '0']);
  });
  it('Pin(n, Pin.OUT, value=1) starts high', () => {
    expect(run(S3, 'p = Pin(2, Pin.OUT, value=1)\nprint(p.value())').out).toEqual(['1']);
  });
  it('Pin(n, value=1) with no mode is an output that starts high', () => {
    expect(run(S3, 'p = Pin(2, value=1)\nprint(p.value())').out).toEqual(['1']);
  });
  it('a Pin instance is callable: p(1) writes and p() reads', () => {
    expect(run(S3, 'p = Pin(2, Pin.OUT)\np(1)\nprint(p())\np(0)\nprint(p())').out).toEqual(['1', '0']);
  });
  it('Pin.irq is refused loudly, with the handler not run', () => {
    const r = run(S3, 'p = Pin(4, Pin.IN)\np.irq(Pin.IRQ_FALLING)\nprint(5)');
    expect(r.out).toEqual(['5']);
    expect(r.notices.join('|')).toMatch(/Pin\.irq\(\): the simulator did not model this fully/);
  });
  it('Pin.PULL_DOWN and Pin.OPEN_DRAIN are named as not modelled', () => {
    expect(run(S3, 'p = Pin(4, Pin.IN, Pin.PULL_DOWN)\nprint(1)').notices.join('|')).toMatch(/Pin\(\) pull-down/);
    expect(run(S3, 'p = Pin(4, Pin.OPEN_DRAIN)\nprint(1)').notices.join('|')).toMatch(/Pin\(\) open-drain/);
  });
  it('a Pin method that is not modelled is named, not silent', () => {
    expect(run(S3, 'p = Pin(2, Pin.OUT)\np.mode()\nprint(1)').notices.join('|')).toMatch(/Pin\.mode\(\): the simulator did not model this fully/);
  });
  it('Pin.init(Pin.OUT) switches the pin to an output', () => {
    expect(run(S3, 'p = Pin(2)\np.init(Pin.OUT)\np.toggle()\nprint(p.value())').out).toEqual(['1']);
  });
});

describe('machine.PWM', () => {
  it('freq and duty read back what was set', () => {
    expect(run(S3, 'pw = PWM(Pin(2))\npw.freq(1000)\nprint(pw.freq())\npw.duty(512)\nprint(pw.duty())\npw.duty_u16(32768)\nprint(pw.duty_u16())').out).toEqual(['1000', '512', '32768']);
  });
  it('constructor keywords freq= and duty= are kept', () => {
    expect(run(S3, 'pw = PWM(Pin(2), freq=2000, duty=256)\nprint(pw.freq())\nprint(pw.duty())').out).toEqual(['2000', '256']);
  });
  it('reading freq before it is set says so', () => {
    const r = run(S3, 'pw = PWM(Pin(2))\nprint(pw.freq())');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/PWM\.freq\(\): the simulator did not model this fully/);
  });
  it('reading duty before it is set says so', () => {
    expect(run(S3, 'pw = PWM(Pin(2))\nprint(pw.duty())').notices.join('|')).toMatch(/PWM\.duty\(\): the simulator did not model this fully/);
  });
  it('an unknown PWM method is named', () => {
    expect(run(S3, 'pw = PWM(Pin(2))\npw.duty_ns(5)\nprint(1)').notices.join('|')).toMatch(/PWM\.duty_ns\(\): the simulator did not model this fully/);
  });
});

describe('machine.ADC', () => {
  const w = (a: any, b: any) => ({ id: a.id + b.id, from: { nodeId: a.n, pinId: a.p }, to: { nodeId: b.n, pinId: b.p } });
  const v = { id: 'v', kind: 'power-3v3', x: 0, y: 0 } as any;
  const wired = { components: [v], wires: [w({ id: 'a', n: 'b', p: 'GP26' }, { id: 'c', n: 'v', p: 'OUT' })] };
  it('read_u16 is 16 bit (a 3.3 V input is full scale, not 4095)', () => {
    const r = run('rp2040-pico', 'a = ADC(Pin(26))\nprint(a.read_u16())', wired);
    expect(Number(r.out[0])).toBeGreaterThan(60000);
  });
  it('read_u16 widens the 12-bit value as (raw<<4)|(raw>>8): full scale is 65535, not 65520', () => {
    expect(run('rp2040-pico', 'a = ADC(Pin(26))\nprint(a.read_u16())', wired).out).toEqual(['65535']);
  });
  it('read_u16 of a non-full-scale input follows the same formula', () => {
    const half = { components: [{ id: 'r1', kind: 'resistor', x: 0, y: 0, props: { resistance: 19500 } } as any, { id: 'r2', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } } as any, v, { id: 'g', kind: 'power-gnd', x: 0, y: 0 } as any],
      wires: [w({ id: 'a', n: 'v', p: 'OUT' }, { id: 'b', n: 'r1', p: 'A' }), w({ id: 'c', n: 'r1', p: 'B' }, { id: 'd', n: 'r2', p: 'A' }), w({ id: 'e', n: 'r2', p: 'B' }, { id: 'f', n: 'g', p: 'GND' }), w({ id: 'h', n: 'b', p: 'GP26' }, { id: 'i', n: 'r1', p: 'B' })] };
    const o = Number(run('rp2040-pico', 'a = ADC(Pin(26))\nprint(a.read_u16())', half).out[0]);
    const raw = o >> 4;
    expect(raw).toBeGreaterThan(150);
    expect(raw).toBeLessThan(250);
    expect(o).toBe((raw << 4) | (raw >> 8));
  });
  it('ADC.read() on a Pico is not a MicroPython method here and is named', () => {
    expect(run('rp2040-pico', 'a = ADC(Pin(26))\nprint(a.read())').notices.join('|')).toMatch(/ADC\.read\(\): the simulator did not model this fully/);
  });
  it('ADC.atten is named as not modelled', () => {
    expect(run(S3, 'a = ADC(Pin(4))\na.atten(3)\nprint(1)').notices.join('|')).toMatch(/ADC\.atten\(\): the simulator did not model this fully/);
  });
});

describe('a write with no pad to land on', () => {
  // The rpi5-traffic-python sample is a Linux SBC: it is outside the pad model, which covers rp2 and esp32 only. Its
  // Pin.value(1) used to reach padWriteValue with a null pad and turn into "internal error (Cannot read properties of
  // null (reading 'port'))" — a false alarm on working code. The old per-pin summary is the right answer there, and no
  // notice is owed: nothing is missing, the board is simply outside the model.
  it('a board outside the pad model writes its pin and says nothing', () => {
    const r = run('rpi-5', "p = Pin(17, Pin.OUT)\np.value(1)\nprint(p.value())\np.off()\nprint(p.value())");
    expect(r.out).toEqual(['1', '0']);
    expect(r.notices).toEqual([]);
  });
  // The header pin table is not the board's gpio set, and a notice keyed on it called the Pico W's own LED pin missing:
  // GPIO25 drives the on-board LED and is not a header pad. This pins that a modelled board's non-header gpio writes
  // quietly, which is what the gate caught on mpyMachineModule.test.ts.
  it('a number with no row in this board table is the port zeroed entry, with a notice of ours', () => {
    // RPI_PICO_W's pins.csv has no GPIO25 row, so machine_pin_obj_table[25] is zero-initialised: the port hands back an
    // object with id 0 and no name. We do the same and say so, because the port stays silent.
    const r = run('rp2040-pico-w', "p = Pin(25, Pin.OUT)\np.value(1)\nprint(p.value())");
    expect(r.out).toEqual(['1']);
    expect(r.notices.join('|')).toMatch(/has no row in this board's pin table/);
  });
  it('a gpio the modelled board does have still reaches its pad', () => {
    const r = run(S3, "p = Pin(4, Pin.OUT)\np.value(1)\nprint(p.value())");
    expect(r.out).toEqual(['1']);
    expect(r.notices).toEqual([]);
  });
});

describe('print(pin) is the pad, end to end', () => {
  // Every shape below is what the port's own machine_pin_print produces, and the path from Pin() to the printed text has
  // to hold for each one: a pad read at print time, a name from the port, and the mode word the port tests for.
  const reprs = (kind: string, body: string) => run(kind, body).out.join('|');
  // One case per shape, each in its own run: the pad belongs to the gpio, so a second Pin() on the same gpio would
  // inherit the first one's open-drain bit (rp2 clears it only in the alternate-function branch) and the shapes would
  // stop being independent.
  it('rp2 prints mode=IN for a bare Pin', () => {
    expect(reprs('rp2040-pico-w', 'print(Pin(15))')).toBe('Pin(GPIO15, mode=IN)');
  });
  it('rp2 prints mode=OUT for Pin.OUT', () => {
    expect(reprs('rp2040-pico-w', 'print(Pin(15, Pin.OUT))')).toBe('Pin(GPIO15, mode=OUT)');
  });
  it('rp2 prints mode=OPEN_DRAIN for Pin.OPEN_DRAIN', () => {
    expect(reprs('rp2040-pico-w', 'print(Pin(15, Pin.OPEN_DRAIN))')).toBe('Pin(GPIO15, mode=OPEN_DRAIN)');
  });
  it('rp2 prints mode=IN with pull=PULL_UP', () => {
    expect(reprs('rp2040-pico-w', 'print(Pin(15, Pin.IN, Pin.PULL_UP))')).toBe('Pin(GPIO15, mode=IN, pull=PULL_UP)');
  });
  // The GP shape belongs to a board that has the pin. A Pico W does not: its pins.csv is GP0-GP22, GP26-GP28, WL_GPIO0-2
  // and LED, with no GPIO25, so the case that used to assert GP25 on a Pico W was asserting a string for a pin that board
  // does not have. A plain Pico 2040 does have GP25.
  it('rp2 names the pin the way the port does: GP25 on a Pico', () => {
    expect(reprs('rp2040-pico', 'print(Pin(25))')).toBe('Pin(GPIO25, mode=IN)');
  });
  // The Pico W's user LED is an external pin on the wireless chip, and pins.csv gives it two names for one id, so the
  // port prints whichever name the program used: machine_pin_print prints self->name (ports/rp2/machine_pin.c:218), and
  // the is_ext_pin branch (240-245) prints the mode word only, never a pull or an alt.
  it('the Pico W LED prints the cpu name, not the alias the program asked for', () => {
    // Corrected 2026-12-11 against the port's own source: machine_pin_find returns the cpu pin object for every alias
    // (tools/boardgen.py parse_board_csv adds board names to one pin), and machine_pin_print prints self->name, which
    // rp2_prefix.c's PIN macro sets from the cpu name. So LED and WL_GPIO0 both print EXT_GPIO0.
    expect(reprs('rp2040-pico-w', "print(Pin('LED'))")).toBe('Pin(EXT_GPIO0, mode=IN)');
    expect(reprs('rp2040-pico-w', "print(Pin('WL_GPIO0'))")).toBe('Pin(EXT_GPIO0, mode=IN)');
    // The ext branch's mode word is set from is_output (ports/rp2/machine_pin.c:240-245), so an OUT object prints OUT
    // and not IN. Pinning it here because forcing that word to a constant IN kept all four suites green: padRepr, which
    // mpyPad.test.ts asserts, is a different function and never reaches this branch.
    expect(reprs('rp2040-pico-w', "print(Pin('LED', Pin.OUT))")).toBe('Pin(EXT_GPIO0, mode=OUT)');
    expect(reprs('rp2040-pico-w', "print(Pin('WL_GPIO0', Pin.OUT))")).toBe('Pin(EXT_GPIO0, mode=OUT)');
  });
  it('names resolve through the board aliases to one object, and the print is the cpu name', () => {
    // RPI_PICO's pins.csv aliases GPIO25 twice, as GP25 and as LED: both names are the same object, so both print GPIO25.
    expect(reprs('rp2040-pico', "print(Pin('GP25'))")).toBe('Pin(GPIO25, mode=IN)');
    expect(reprs('rp2040-pico', "print(Pin('LED'))")).toBe('Pin(GPIO25, mode=IN)');
    // A board whose csv names many pins: D0 and A0 are both GPIO26 on the XIAO.
    expect(reprs('xiao-rp2040', "print(Pin('D0'))")).toBe('Pin(GPIO26, mode=IN)');
    expect(reprs('xiao-rp2040', "print(Pin('A0'))")).toBe('Pin(GPIO26, mode=IN)');
    // The Feather names exactly one pin, its LED on GPIO13.
    expect(reprs('feather-rp2040', "print(Pin('LED'))")).toBe('Pin(GPIO13, mode=IN)');
    expect(reprs('feather-rp2040', 'print(Pin(13))')).toBe('Pin(GPIO13, mode=IN)');
  });
  it('a number outside the chip range is invalid pin, and a name the board lacks is unknown named pin', () => {
    // NUM_BANK0_GPIOS is 30 on RP2040 (pico-sdk src/rp2040/hardware_regs/include/hardware/platform_defs.h), so 0 to
    // 29 is the range and 30 is out of it (ports/rp2/machine_pin.c, machine_pin_find).
    expect(run('rp2040-pico', 'print(Pin(30))').notices.join('|')).toMatch(/invalid pin/);
    expect(run('rp2040-pico-w', 'print(Pin(99))').notices.join('|')).toMatch(/invalid pin/);
    // RPI_PICO_W's pins.csv has no GP25 row, so the name is unknown there while it is a real name on a plain Pico.
    expect(run('rp2040-pico-w', "print(Pin('GP25'))").notices.join('|')).toMatch(/unknown named pin "GP25"/);
  });
  // Reviewer B on 8834ff690: the RP2040 constant was pinned only from above. Pin(30) is invalid pin at 30 and at 29, so a
  // constant of 29 left every case green. RPI_PICO's pins.csv has no GPIO29 row, so on the port 29 is inside the range and
  // comes back as the zeroed entry, which is what a constant of 29 would break.
  it('the RP2040 range is pinned from below too: Pin(29) on a plain Pico is the zeroed entry', () => {
    const r = run('rp2040-pico', 'print(Pin(29))');
    expect(r.out).toEqual(['Pin(, mode=IN)']);
    expect(r.notices.join('|')).toMatch(/has no row in this board's pin table/);
  });
  // The RP2350 range, read 2026-12-12 rather than inherited from make-pins.py's shared comment: pico-sdk's pico2.h sets
  // PICO_RP2350A 1, rp2350's platform_defs.h makes NUM_BANK0_GPIOS 30 under that define (48 on a QFN-80 RP2350B), and
  // MicroPython's RPI_PICO2 build leaves PICO_NUM_GPIOS at its 30 default. RPI_PICO2's pins.csv has no GPIO29 row, so 29
  // is inside the range and comes back as the zeroed entry while 30 is outside it and refused. Both sides are asserted:
  // a count of 48 would let Pin(30) through, and a count of 29 would refuse Pin(29).
  it('the RP2350 chip range is 30 on the Pico 2: 29 is inside and zeroed, 30 is out', () => {
    const inside = run('rp2350-pico2', 'print(Pin(29))');
    expect(inside.out).toEqual(['Pin(, mode=IN)']);
    expect(inside.notices.join('|')).toMatch(/has no row in this board's pin table/);
    expect(run('rp2350-pico2', 'print(Pin(30))').notices.join('|')).toMatch(/invalid pin/);
  });
  it('a pin the port table does not have is refused with the port sentence', () => {
    expect(run('rp2040-pico', "print(Pin('abc'))").notices.join('|')).toMatch(/unknown named pin "abc"/);
    // esp32's own sentence is "invalid pin" for a string and an int alike; it never says "not a valid pin identifier".
    expect(run('esp32-s3', "print(Pin('abc'))").notices.join('|')).toMatch(/invalid pin/);
    expect(run('esp32-s3', "print(Pin('abc'))").notices.join('|')).not.toMatch(/not a valid pin identifier/);
  });
  // A plain Pico's LED is GPIO25, a real chip pin, so the port prints GP25 and not the name the program typed: the
  // is_ext_pin branch only takes the wireless chip's pins. This case exists because the ext-name change broke exactly
  // this string and the suite was green either way.
  it("the plain Pico's LED still prints GP25, the chip pin the port prints", () => {
    expect(reprs('rp2040-pico', "print(Pin('LED'))")).toBe('Pin(GPIO25, mode=IN)');
    expect(reprs('rp2040-pico', "print(Pin('LED', Pin.OUT))")).toBe('Pin(GPIO25, mode=OUT)');
  });
  it('esp32 prints the gpio number and its own mode constants', () => {
    expect(reprs('esp32-s3', 'print(Pin(4, Pin.OUT))')).toBe('Pin(4, mode=Pin.OUT)');
  });
  it('a board outside the pad model prints the raw object and says nothing', () => {
    const r = run('rpi-5', 'print(Pin(17, Pin.OUT))');
    expect(r.out).toEqual(['[object Object]']);
    expect(r.notices).toEqual([]);
  });
  it('the printed mode follows the pad, not the last call: init() after the write changes the print', () => {
    expect(reprs('rp2040-pico-w', 'p = Pin(15, Pin.OUT)\nprint(p)\np.init(Pin.IN)\nprint(p)'))
      .toBe('Pin(GPIO15, mode=OUT)|Pin(GPIO15, mode=IN)');
  });
});

// The latch is the one thing a write changes that no user-visible output reflects: print() derives mode and pull from the
// pad, and value()/toggle() read the per-pin drive summary. These cases read the pad through the runtime's test-facing
// accessor, so dropping the pad write from on(), off() or toggle() turns exactly one of them red.
describe('on, off and toggle reach the pad', () => {
  const latchAfter = (body: string): boolean | undefined => {
    const cb: any = new Proxy({}, { get: () => () => 0 });
    const kind = 'rp2040-pico-w';
    const rt: any = new SourceFirmwareRuntime({ id: 'b', boardKind: kind } as any, getBoardDefinition(kind) as any,
      `from machine import Pin\n${body}\n`, 'micropython', cb);
    for (let i = 0; i < 4; i++) rt.step(20);
    const hit = rt.getMpyPads().find(([gpio]: [number, unknown]) => gpio === 15);
    return hit ? hit[1].latch : undefined;
  };
  it('on() sets the latch', () => {
    expect(latchAfter('p = Pin(15, Pin.OUT)\np.on()')).toBe(true);
  });
  it('off() clears a latch that was set at construction', () => {
    expect(latchAfter('p = Pin(15, Pin.OUT, value=1)\np.off()')).toBe(false);
  });
  it('toggle() flips the latch from the power-on state', () => {
    expect(latchAfter('p = Pin(15, Pin.OUT)\np.toggle()')).toBe(true);
  });
  it('the accessor hands out copies, so a caller cannot write into the pad model', () => {
    const cb: any = new Proxy({}, { get: () => () => 0 });
    const kind = 'rp2040-pico-w';
    const rt: any = new SourceFirmwareRuntime({ id: 'b', boardKind: kind } as any, getBoardDefinition(kind) as any,
      'from machine import Pin\np = Pin(15, Pin.OUT, value=1)\n', 'micropython', cb);
    for (let i = 0; i < 4; i++) rt.step(20);
    const first = rt.getMpyPads().find(([gpio]: [number, unknown]) => gpio === 15)[1];
    first.latch = false;
    expect(rt.getMpyPads().find(([gpio]: [number, unknown]) => gpio === 15)[1].latch).toBe(true);
  });
});

// value() is the fourth pad write, and on an open-drain pin it is the one that moves the direction: rp2 does
// gpio_set_dir(self->id, 1 - value), so the pad's dirOut is the inverse of the value written and the latch is the value
// itself. These read the pad through getMpyPads(), the same surface the on/off/toggle cases use.
describe('value() reaches the pad on an open-drain pin', () => {
  const padAfter = (body: string): { dirOut: boolean; latch: boolean } | undefined => {
    const cb: any = new Proxy({}, { get: () => () => 0 });
    const kind = 'rp2040-pico-w';
    const rt: any = new SourceFirmwareRuntime({ id: 'b', boardKind: kind } as any, getBoardDefinition(kind) as any,
      `from machine import Pin\n${body}\n`, 'micropython', cb);
    for (let i = 0; i < 4; i++) rt.step(20);
    const hit = rt.getMpyPads().find(([gpio]: [number, unknown]) => gpio === 15);
    return hit ? { dirOut: hit[1].dirOut, latch: hit[1].latch } : undefined;
  };
  it('value(1) leaves the direction in and the latch set', () => {
    expect(padAfter('p = Pin(15, Pin.OPEN_DRAIN)\np.value(1)')).toEqual({ dirOut: false, latch: true });
  });
  // on() first, so the case can tell the write from its absence: on() leaves the pad in with the latch set, and value(0)
  // is what turns it back to out with the latch clear. Without the write the pad stays in and latched.
  it('value(0) after on() leaves the direction out and the latch clear', () => {
    expect(padAfter('p = Pin(15, Pin.OPEN_DRAIN)\np.on()\np.value(0)')).toEqual({ dirOut: true, latch: false });
  });
  // The carry, asserted rather than described: the open-drain bit survives init(IN) on rp2, so the second Pin() on the
  // same gpio prints OPEN_DRAIN with the new pull.
  it('the open-drain bit carries across a later Pin() on the same gpio, and the print says so', () => {
    const out = run('rp2040-pico-w', 'Pin(15, Pin.OPEN_DRAIN)\nprint(Pin(15, Pin.IN, Pin.PULL_UP))').out;
    expect(out).toEqual(['Pin(GPIO15, mode=OPEN_DRAIN, pull=PULL_UP)']);
  });
});

describe('badger-2350, whose board definition lives in the product repo', () => {
  // Pimoroni ships this board's MicroPython definition in pimoroni/badger2350/board (pins.csv, mpconfigboard.cmake, the
  // board header), so the board has the port's chip pin table like any rp2 board and prints what the port prints. Before
  // this commit its kind matched neither /pico|rp2040/ nor /^esp32/, so it had no pad port and every print was
  // [object Object]: a JavaScript artifact where a board should print a pin.
  it('a name resolves to the cpu pin, and the print is the cpu name', () => {
    expect(run('badger-2350', "print(Pin('CL0'))").out).toEqual(['Pin(GPIO0, mode=IN)']);
    expect(run('badger-2350', "print(Pin('BUTTON_A'))").out).toEqual(['Pin(GPIO7, mode=IN)']);
  });
  it('a write reaches the gpio its row names, and not the hole beside it', () => {
    // B on c735d5390: a wrong gpio in a table row was invisible. Mapping BUTTON_A to GPIO8 and leaving its cpuName alone
    // kept all 55 cases green, because the case printed the object it had built instead of the pin the table points at.
    // So this asserts the gpio the row names, read back through a fresh Pin built by number, and the hole beside it:
    // GPIO8 has no row, so it is the port's zeroed entry, which acts on GPIO0 and must not show BUTTON_A's write.
    const r = run('badger-2350', "p = Pin('BUTTON_A', Pin.OUT)\np.value(1)\nprint(p)\nprint(p.value())\nprint(Pin(7))\nprint(Pin(8))");
    expect(r.out).toEqual(['Pin(GPIO7, mode=OUT)', '1', 'Pin(GPIO7, mode=OUT)', 'Pin(, mode=IN)']);
    expect(r.notices.join('|')).toMatch(/has no row in this board's pin table/);
    // One row past the hole: BUTTON_B is GPIO9, so driving it prints GPIO9 and leaves the hole alone. A table shifted by
    // one anywhere in this csv has to show up here.
    const r2 = run('badger-2350', "q = Pin('BUTTON_B', Pin.OUT)\nq.value(1)\nprint(Pin(9))\nprint(Pin(8))");
    expect(r2.out).toEqual(['Pin(GPIO9, mode=OUT)', 'Pin(, mode=IN)']);
  });
  it('a number with no row is the zeroed entry, and the range is the RP2350A 30', () => {
    const r = run('badger-2350', 'print(Pin(25))');
    expect(r.out).toEqual(['Pin(, mode=IN)']);
    expect(r.notices.join('|')).toMatch(/has no row in this board's pin table/);
    expect(run('badger-2350', 'print(Pin(30))').notices.join('|')).toMatch(/invalid pin/);
    // And from below, as B asked on c735d5390: chipGpioCount 29 kept all 55 cases green because Pin(30) is invalid at 29
    // too. The csv stops at 28, so 29 is inside the range and is the zeroed entry.
    const r29 = run('badger-2350', 'print(Pin(29))');
    expect(r29.out).toEqual(['Pin(, mode=IN)']);
    expect(r29.notices.join('|')).toMatch(/has no row in this board's pin table/);
  });
  it('the external pin prints its own name and a mode word, nothing else', () => {
    expect(run('badger-2350', "print(Pin('CHARGE_STAT'))").out).toEqual(['Pin(EXT_GPIO2, mode=IN)']);
    expect(run('badger-2350', "print(Pin('CHARGE_STAT', Pin.OUT))").out).toEqual(['Pin(EXT_GPIO2, mode=OUT)']);
  });
  it('the external pin does not drive a bank0 pad: GPIO1 stays an input when CHARGE_STAT is an output', () => {
    // The string case above cannot see this. A mutant that mapped the external pin onto NO_LED (-1, so EXT_GPIO2 landed on
    // pad 1) kept every suite green: the print was identical and the wrong pad was the one being driven. This is the half
    // that case could not see.
    const r = run('badger-2350', "p = Pin('CHARGE_STAT', Pin.OUT)\np.value(1)\nprint(Pin('CL1'))");
    expect(r.out).toEqual(['Pin(GPIO1, mode=IN)']);
  });
  it("the board has no LED row, so Pin('LED') is the port's unknown named pin", () => {
    expect(run('badger-2350', "print(Pin('LED'))").notices.join('|')).toMatch(/unknown named pin "LED"/);
  });
});
