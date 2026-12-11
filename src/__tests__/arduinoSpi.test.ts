// Arduino SPI.h in master mode into a 74HC595. The acceptance is that the byte crossed a wire: the shift register the
// sketch writes and the byte it reads back are both the part's, so a case that passes with the part removed cannot be
// written by accident. The clock mutant (see docs/validation/boards/spi-avr-uno.md) drops the clocks and this file goes red.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { FirmwareBinaryInfo, TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire =>
  ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

/** Uno on the bus: D13 SCK, D11 MOSI, D12 MISO, D10 SS used as the 595's latch clock. */
const rig = (code: string, extra: TcsWire[] = [], extraParts: any[] = []): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'spi', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: code }] },
  components: [
    { id: 'sr', kind: 'ic-74hc595', x: 300, y: 0 },
    { id: 'v', kind: 'power-5v', x: 0, y: 300 },
    { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
    ...extraParts,
  ],
  wires: [
    w('1', ['uno', 'D13'], ['sr', 'SRCLK']),
    w('2', ['uno', 'D11'], ['sr', 'SER']),
    w('3', ['uno', 'D10'], ['sr', 'RCLK']),
    w('4', ['uno', 'D12'], ['sr', 'QH']), // QH' (serial out) answers on MISO
    w('5', ['v', 'OUT'], ['sr', 'VCC']),
    w('6', ['gnd', 'GND'], ['sr', 'GND']),
    w('7', ['v', 'OUT'], ['sr', 'SRCLR']), // SRCLR is active low: held high, the register shifts
    w('8', ['gnd', 'GND'], ['sr', 'OE']), // OE low: the outputs follow the storage register
    ...extra,
  ],
}) as unknown as TcsProject;

function run(p: TcsProject, steps = 40) {
  const e = new SimulationEngine(p);
  for (let i = 0; i < steps; i++) e.step(20);
  const serial = ((e.getSerialLogs() as Record<string, string>).uno ?? '').split(/\r?\n/).filter((l) => l !== '');
  const bits = (e as unknown as { peripheralState: { shiftRegisterBits: Record<string, number> } }).peripheralState.shiftRegisterBits;
  const spi = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'SPI');
  const sim = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { serial, bits, spi, sim };
}

const SHIFT_AND_LATCH = `#include <SPI.h>
void setup() { SPI.begin(); pinMode(10, OUTPUT); SPI.transfer(0xA5); digitalWrite(10, HIGH); }
void loop() {}`;

/** Little-endian bytes of 16-bit AVR instruction words, the shape the hex runner takes. */
function firmware(words: number[]): FirmwareBinaryInfo {
  const bytes = words.flatMap((w) => [w & 0xff, w >> 8]);
  return {
    format: 'ihex', fileName: 'spi.hex', bytes, baseAddress: 0, entryPoint: 0, totalBytes: bytes.length,
    blocks: [{ address: 0, data: bytes }] as FirmwareBinaryInfo['blocks'], checksumValid: true,
  };
}

/**
 * A compiled program, no source runtime involved: SPCR = 0x51 (SPE, MSTR, f/4), then transfer 0xA5 through SPDR and
 * wait for SPIF, then latch it out on D10 (sbi DDRB,2 then sbi PORTB,2).
 */
const HEX_PROGRAM = firmware([
  0xe501, // ldi r16, 0x51
  0x9300, 0x004c, // sts 0x4c, r16   SPCR
  0xea15, // ldi r17, 0xa5
  0x9310, 0x004e, // sts 0x4e, r17   SPDR: clocks the byte out
  0x9120, 0x004d, // lds r18, 0x4d   SPSR
  0xff27, // sbrs r18, 7     skip the jump while SPIF is clear
  0xcffd, // rjmp back to the lds
  0x9130, 0x004e, // lds r19, 0x4e   SPDR: what came back
  0x9a22, // sbi DDRB, 2     D10 is the latch clock
  0x9a2a, // sbi PORTB, 2    rising edge on RCLK
  0xcfff, // rjmp .-2        done
]);

describe('Arduino SPI master into a 74HC595', () => {
  it('a transferred byte reaches the shift register and the storage register', () => {
    const r = run(rig(SHIFT_AND_LATCH));
    expect(r.bits.sr).toBe(0xa5);
  });

  it('the byte that comes back is the one the part shifted out, not a constant', () => {
    const r = run(rig(`#include <SPI.h>
void setup() { Serial.begin(9600); SPI.begin(); SPI.transfer(0x3C); Serial.println(SPI.transfer(0x81), HEX); }
void loop() {}`));
    expect(r.serial).toEqual(['3C']);
  });

  it('a part whose latch clock is on another pin shifts the same bits but latches nothing', () => {
    // sr2 rides the same SCK and MOSI, but its RCLK is D9, which the sketch holds low: it must not answer.
    const extra: TcsWire[] = [
      w('9', ['uno', 'D13'], ['sr2', 'SRCLK']),
      w('10', ['uno', 'D11'], ['sr2', 'SER']),
      w('11', ['uno', 'D9'], ['sr2', 'RCLK']),
      w('12', ['v', 'OUT'], ['sr2', 'VCC']),
      w('13', ['gnd', 'GND'], ['sr2', 'GND']),
      w('14', ['v', 'OUT'], ['sr2', 'SRCLR']),
      w('15', ['gnd', 'GND'], ['sr2', 'OE']),
    ];
    const r = run(rig(`#include <SPI.h>
void setup() { SPI.begin(); pinMode(10, OUTPUT); pinMode(9, OUTPUT); digitalWrite(9, LOW); SPI.transfer(0xA5); digitalWrite(10, HIGH); }
void loop() {}`, extra, [{ id: 'sr2', kind: 'ic-74hc595', x: 600, y: 0 }]));
    expect(r.bits.sr).toBe(0xa5);
    expect(r.bits.sr2).toBeUndefined();
  });

  it('the buffer form is refused loudly and never touches the bus', () => {
    // B found this on the first head: Number([1,2,3]) is NaN, the mask made it 0, and a zero was clocked into every
    // part on the bus, which with a latch moved the outputs. A refusal is right; a silent wrong byte is not.
    const r = run(rig(`#include <SPI.h>
void setup() { Serial.begin(9600); SPI.begin(); pinMode(10, OUTPUT); byte buf[3] = {1, 2, 3}; SPI.transfer(buf, 3); digitalWrite(10, HIGH); }
void loop() {}`));
    const sim = (r as unknown as { sim: string[] }).sim ?? [];
    expect(sim.join('|')).toMatch(/SPI\.transfer\(\) is not implemented/);
    expect(r.spi.length).toBe(0); // nothing reached the bus
    expect(r.bits.sr).toBe(0); // the sketch's latch edge fired, but the register was still at reset: nothing was clocked in
  });

  it('compiled .hex firmware shifts a byte and latches it: the outputs move', () => {
    // The hex half of this slice, which had no case at all until B drove it: the registers worked, but the part never
    // latched because the AVR runner reported pins without the onPinWrite path the 595 listens on.
    const p = rig('', [], []);
    const hexProject = {
      ...p,
      boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 9600, libraries: [], firmwareBinary: HEX_PROGRAM }],
      fileGroups: { g: [] },
    } as unknown as TcsProject;
    const r = run(hexProject);
    expect(r.bits.sr).toBe(0xa5);
    expect(r.spi.length).toBe(1); // one transfer, one report: it used to be reported twice
    expect(String(r.spi[0].summary)).toContain('sent 0xa5');
  });

  it('one clock edge is one shift: touching another pin on the same port does not shift again', () => {
    // B's finding: the AVR runner reports a level only when it changes, and without that gate a port sync reports
    // every pin again, so a part that shifts on a high level shifts once per sync. This program sets SER (D11) high,
    // gives one rising edge on SRCLK (D13), then touches D8 on the same port and latches: one bit, so 0x01. With the
    // gate removed the register ends at 0xFF, eight shifts of a 1, and no other case notices.
    const program = firmware([
      0x9a23, // sbi DDRB, 3   D11 SER out
      0x9a25, // sbi DDRB, 5   D13 SRCLK out
      0x9a22, // sbi DDRB, 2   D10 RCLK out
      0x9a20, // sbi DDRB, 0   D8 out
      0x9a2b, // sbi PORTB, 3  SER high
      0x9a2d, // sbi PORTB, 5  SRCLK rising edge: one bit shifted in
      0x9a28, // sbi PORTB, 0  another pin on the same port: must not shift again
      0x9a2a, // sbi PORTB, 2  RCLK rising edge: latch
      0xcfff, // rjmp .-2
    ]);
    const p = rig('', [], []);
    const hexProject = {
      ...p,
      boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 9600, libraries: [], firmwareBinary: program }],
      fileGroups: { g: [] },
    } as unknown as TcsProject;
    const r = run(hexProject);
    expect(r.bits.sr).toBe(0x01);
  });

  it('the transfer is reported on the SPI bus, with the byte each way', () => {
    const r = run(rig(SHIFT_AND_LATCH));
    expect(r.spi.length).toBe(1);
    expect(String(r.spi[0].summary)).toContain('sent 0xa5');
  });
});
