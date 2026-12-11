// Arduino SPI.h in master mode into a 74HC595. The acceptance is that the byte crossed a wire: the shift register the
// sketch writes and the byte it reads back are both the part's, so a case that passes with the part removed cannot be
// written by accident. The clock mutant (see docs/validation/boards/spi-avr-uno.md) drops the clocks and this file goes red.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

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
  return { serial, bits, spi };
}

const SHIFT_AND_LATCH = `#include <SPI.h>
void setup() { SPI.begin(); pinMode(10, OUTPUT); SPI.transfer(0xA5); digitalWrite(10, HIGH); }
void loop() {}`;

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

  it('the transfer is reported on the SPI bus, with the byte each way', () => {
    const r = run(rig(SHIFT_AND_LATCH));
    expect(r.spi.length).toBe(1);
    expect(String(r.spi[0].summary)).toContain('sent 0xa5');
  });
});
