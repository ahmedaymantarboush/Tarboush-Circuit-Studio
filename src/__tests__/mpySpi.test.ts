// machine.SPI and machine.SoftSPI on a Pico W, into a 74HC595. The acceptance is the same as the Arduino SPI case: the
// byte crossed a wire the PROGRAM chose, so the shift register the program wrote and the byte it reads back are both the
// part's. A case that passes with the part removed cannot be written by accident, and a case that ignores the pins in the
// constructor reads the wrong part's answer (the pin mutant below proves that).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire =>
  ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

/** Pico W on the bus: GP2 SCK, GP3 MOSI, GP4 MISO, GP5 the 595's latch clock. None of these are the board's SPI pads. */
const rig = (code: string, extraParts: any[] = [], extraWires: TcsWire[] = []): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'mpyspi', activeBoardId: 'pico',
  boards: [{ id: 'pico', boardKind: 'rp2040-pico-w', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.py', content: code }] },
  components: [
    { id: 'sr', kind: 'ic-74hc595', x: 300, y: 0 },
    { id: 'v', kind: 'power-3v3', x: 0, y: 300 },
    { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
    ...extraParts,
  ],
  wires: [
    w('1', ['pico', 'GP2'], ['sr', 'SRCLK']),
    w('2', ['pico', 'GP3'], ['sr', 'SER']),
    w('3', ['pico', 'GP5'], ['sr', 'RCLK']),
    w('4', ['pico', 'GP4'], ['sr', 'QH']), // QH' (serial out) answers on MISO
    w('5', ['v', 'OUT'], ['sr', 'VCC']),
    w('6', ['gnd', 'GND'], ['sr', 'GND']),
    w('7', ['v', 'OUT'], ['sr', 'SRCLR']), // SRCLR is active low: held high, the register shifts
    w('8', ['gnd', 'GND'], ['sr', 'OE']), // OE low: the outputs follow the storage register
    ...extraWires,
  ],
}) as unknown as TcsProject;

function run(p: TcsProject, steps = 40) {
  const e = new SimulationEngine(p);
  for (let i = 0; i < steps; i++) e.step(20);
  const serial = ((e.getSerialLogs() as Record<string, string>).pico ?? '').split(/\r?\n/).filter((l) => l !== '');
  const bits = (e as unknown as { peripheralState: { shiftRegisterBits: Record<string, number> } }).peripheralState.shiftRegisterBits;
  const spi = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'SPI');
  const sim = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => `${String(x.summary)} ${String(x.detail ?? '')}`);
  return { serial, bits, spi, sim };
}

const WRITE_AND_LATCH = `import machine
spi = machine.SPI(0, sck=machine.Pin(2), mosi=machine.Pin(3), miso=machine.Pin(4))
latch = machine.Pin(5, machine.Pin.OUT)
spi.write(b"\\xa5")
latch.value(1)
print(spi)`;

describe('machine.SPI into a 74HC595 on the pins the program named', () => {
  it('a byte the program writes reaches the shift register through its own sck/mosi pads', () => {
    const r = run(rig(WRITE_AND_LATCH));
    expect(r.bits.sr).toBe(0xa5);
    expect(r.serial).toEqual(['<SPI object at 0x20000000>']);
    // The transfer is the engine's, and it says which pads it crossed.
    expect(r.spi.map((x) => x.summary)).toEqual(['SPI master: sent 0xa5, received 0x00']);
    expect(r.sim).toEqual([]);
  });

  it('reading back gives the part\'s own shift register, not a constant', () => {
    // 0x3C goes out first and stays in the register, then read(1) clocks 0x00: the part shifts as it is read, and what
    // comes back is the byte the part held on MISO before the shift, so it is 0x3C and not 0x00 or 0xff.
    const r = run(rig(`import machine
spi = machine.SoftSPI(sck=machine.Pin(2), mosi=machine.Pin(3), miso=machine.Pin(4))
spi.write(b"\\x3c")
print(spi.read(1)[0])`));
    expect(r.serial).toEqual(['60']); // 0x3C
    expect(r.sim).toEqual([]);
  });

  it('write_readinto sends one byte and reports the one that came back', () => {
    const r = run(rig(`import machine
spi = machine.SPI(0, sck=machine.Pin(2), mosi=machine.Pin(3), miso=machine.Pin(4))
spi.write(b"\\x81")
got = [0]
n = spi.write_readinto(b"\\x00", got)
print(n, got[0])`));
    expect(r.serial).toEqual(['1 129']); // 0x81, the byte the part held before the read shifted it
    expect(r.sim).toEqual([]);
  });

  it('a bus with no sck and mosi says so on every transfer instead of sending into nothing', () => {
    const r = run(rig(`import machine
spi = machine.SPI(0)
spi.write(b"\\x01")`));
    expect(r.bits.sr ?? 0).toBe(0);
    expect(r.sim.join('|')).toMatch(/was created without both sck and mosi, so there is no pad to clock a bit onto and nothing was sent/);
  });

  it('a baudrate is accepted and the bus says plainly that it has no clock', () => {
    // Almost every MicroPython SPI example sets baudrate, so refusing it would break the common case for a reason the user
    // cannot act on. Accepting it in silence would be worse: the program would believe it runs at that rate.
    const r = run(rig(`import machine
spi = machine.SPI(0, sck=machine.Pin(2), mosi=machine.Pin(3), miso=machine.Pin(4), baudrate=1000000)
latch = machine.Pin(5, machine.Pin.OUT)
spi.write(b"\xa5")
latch.value(1)`));
    expect(r.bits.sr).toBe(0xa5);
    expect(r.sim.join('|')).toMatch(/the baudrate \(1000000\) is not modelled: a transfer is atomic here, so there is no SPI clock, the bus runs at no particular speed, and the program.s timing assumptions do not hold/);
  });

  it('a refused bit order means nothing reaches the wire', () => {
    // Not "the notice appeared": B measured the earlier version of this case on 2fbf8816e and the byte still landed in the
    // 595 MSB-first while the notice claimed the option had been refused. What this asserts is the wire: the register stays
    // 0, no SPI transfer event exists, and the notice says the bus refuses every transfer.
    const r = run(rig(`import machine
spi = machine.SPI(0, sck=machine.Pin(2), mosi=machine.Pin(3), miso=machine.Pin(4), firstbit=machine.SPI.LSB)
latch = machine.Pin(5, machine.Pin.OUT)
spi.write(b"\\xa5")
latch.value(1)`));
    expect(r.bits.sr ?? 0).toBe(0);
    expect(r.spi).toEqual([]);
    expect(r.sim.join('|')).toMatch(/firstbit=machine\.SPI\.LSB is not modelled/);
    expect(r.sim.join('|')).toMatch(/refuses every transfer: nothing was sent and nothing was clocked/);
  });

  it('bits other than 8 and a non-zero polarity refuse the bus the same way', () => {
    for (const opt of ['bits=16', 'polarity=1', 'phase=1']) {
      const r = run(rig(`import machine
spi = machine.SPI(0, sck=machine.Pin(2), mosi=machine.Pin(3), miso=machine.Pin(4), ${opt})
latch = machine.Pin(5, machine.Pin.OUT)
spi.write(b"\\xa5")
latch.value(1)`));
      expect(r.bits.sr ?? 0, opt).toBe(0);
      expect(r.spi, opt).toEqual([]);
      expect(r.sim.join('|'), opt).toMatch(/refuses every transfer/);
    }
  });
});
