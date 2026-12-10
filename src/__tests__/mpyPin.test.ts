// MicroPython machine.Pin / PWM / ADC behaviour. Port constant values and ADC scaling are UNVERIFIED (docs not opened); the behaviour tested is the documented method contract.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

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

// What the board prints for a Pin instance, from each port's own print function: rp2's machine_pin_print prints the board pin
// name and bare mode words ("Pin(%q, mode=%q"), esp32's (ESP-IDF 5.5 and later) prints the gpio number and qualifies the mode
// and pull with "Pin." (", mode=%q.%q", ", pull=%q.%q"). Before this, print(p) printed [object Object] with nothing on the Sim
// bus and repr(p), str(p) and f"{p}" each printed an empty line under their own not-modelled notice (measured 2026-12-10).
describe('a Pin instance prints what the board prints', () => {
  const PW = 'rp2040-pico-w';
  const S3B = 'esp32-s3'; // a real catalog kind: 'esp32-s3-devkitc-1' is not one, and getBoardDefinition fell back to the Arduino Nano in silence
  it('rp2 prints the board pin name and the bare mode word', () => {
    expect(run(PW, 'p = Pin(25)\nprint(p)')).toMatchObject({ out: ['Pin(GPIO25, mode=IN)'], notices: [] });
    expect(run(PW, 'p = Pin(15, Pin.OUT)\nprint(p)')).toMatchObject({ out: ['Pin(GPIO15, mode=OUT)'], notices: [] });
  });
  it('rp2 prints the pull the pad holds, unqualified', () => {
    expect(run(PW, 'p = Pin(14, Pin.IN, Pin.PULL_UP)\nprint(p)')).toMatchObject({ out: ['Pin(GPIO14, mode=IN, pull=PULL_UP)'], notices: [] });
  });
  it('esp32 prints the gpio number and qualifies the mode and pull with Pin.', () => {
    expect(run(S3B, 'p = Pin(25)\nprint(p)')).toMatchObject({ out: ['Pin(25, mode=Pin.IN)'], notices: [] });
    expect(run(S3B, 'p = Pin(25, Pin.OUT)\nprint(p)')).toMatchObject({ out: ['Pin(25, mode=Pin.OUT)'], notices: [] });
    expect(run(S3B, 'p = Pin(4, Pin.IN, Pin.PULL_UP)\nprint(p)')).toMatchObject({ out: ['Pin(4, mode=Pin.IN, pull=Pin.PULL_UP)'], notices: [] });
  });
  it('the repr reads the pin when it prints, so init() shows the new mode', () => {
    expect(run(PW, 'p = Pin(15)\nprint(p)\np.init(Pin.OUT)\nprint(p)').out).toEqual(['Pin(GPIO15, mode=IN)', 'Pin(GPIO15, mode=OUT)']);
  });
  it('repr(), str(), the f-string field and a list all print it the same way', () => {
    expect(run(PW, 'p = Pin(25)\nprint(repr(p))\nprint(str(p))\nprint(f"{p}")\nprint([p])').out)
      .toEqual(['Pin(GPIO25, mode=IN)', 'Pin(GPIO25, mode=IN)', 'Pin(GPIO25, mode=IN)', '[Pin(GPIO25, mode=IN)]']);
  });
  it('the Pico W user LED prints the name the port gives it, and the plain Pico LED its GPIO', () => {
    expect(run(PW, 'p = Pin("LED", Pin.OUT)\nprint(p)')).toMatchObject({ out: ['Pin(WL_GPIO0, mode=OUT)'], notices: [] });
    expect(run('rp2040-pico', 'p = Pin("LED", Pin.OUT)\nprint(p)')).toMatchObject({ out: ['Pin(GPIO25, mode=OUT)'], notices: [] });
  });
  it('a pin name the board does not have raises ValueError, as both ports do, on every port', () => {
    for (const board of [PW, S3B]) {
      const r = run(board, 'p = Pin("NOPE")');
      expect(r.out, board).toContain('ValueError: not a valid pin identifier');
    }
  });
  it('a pin driving PWM prints ALT on rp2 and OUT on esp32, never IN', () => {
    expect(run(PW, 'p = Pin(15)\nPWM(p).duty_u16(32768)\nprint(p)').out).toEqual(['Pin(GPIO15, mode=ALT)']);
    expect(run(S3B, 'p = Pin(15)\nPWM(p).duty_u16(32768)\nprint(p)').out).toEqual(['Pin(15, mode=Pin.OUT)']);
  });
  it('a port whose print function has not been read says so instead of printing a format it never uses', () => {
    for (const board of ['stm32f103-bluepill', 'arduino-nano', 'esp8266-nodemcu']) {
      const r = run(board, 'p = Pin(2)\nprint(p)');
      expect(r.out, board).toEqual([]);
      expect(r.notices.join('|'), board).toMatch(/printing a Pin is not modelled on the /);
    }
  });
  it('no marker name on the instance reads back a repr: it answers what any unknown member answers', () => {
    // the repr is in a WeakMap, so there is no member to read; the answer matches the control read of a name nothing defines.
    // (A Pin instance answers an unknown member with a silent 0, which is the pre-existing instance fall-through and its own
    // shape, not something this repr introduced: the point here is that __pyRepr gives the same answer as __nope.)
    const marker = run(PW, 'p = Pin(25)\nprint(p.__pyRepr)');
    const control = run(PW, 'p = Pin(25)\nprint(p.__nope)');
    expect(marker).toEqual(control);
    expect(marker.out).toEqual(['0']);
  });
});
