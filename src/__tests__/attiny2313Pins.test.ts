// The ATtiny2313A used the ATtiny84 layout (14 pins, ADC on PA0-PA7). Verified from the Microchip datasheet, Figure 1-1 PDIP/SOIC
// (https://ww1.microchip.com/downloads/en/DeviceDoc/doc8246.pdf, opened 2026-11-26): 1 PA2/RESET, 2 PD0/RXD, 3 PD1/TXD, 4 PA1, 5 PA0, 6 PD2, 7 PD3, 8 PD4,
// 9 PD5/OC0B, 10 GND, 11 PD6, 12 PB0, 13 PB1, 14 PB2/OC0A, 15 PB3/OC1A, 16 PB4/OC1B, 17 PB5/MOSI/SDA, 18 PB6/MISO, 19 PB7/SCK/SCL, 20 VCC. The chip has no ADC.
// UNVERIFIED: the simulator's pin numbers (PA0-PA2 = 0-2, PB0-PB7 = 8-15, PD0-PD6 = 16-22) follow the attiny84 layout's port-order convention, not an Arduino core.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'attiny2313-dip20')!;
const byId = (id: string) => b.pins.find((p) => p.id === id)!;
const left = b.pins.filter((p) => p.side === 'left').sort((x, y) => x.offset - y.offset).map((p) => p.id);
const right = b.pins.filter((p) => p.side === 'right').sort((x, y) => x.offset - y.offset).map((p) => p.id);

describe('ATtiny2313A DIP-20 pins', () => {
  it('left is pins 1-10 and right is pins 20 down to 11 (datasheet Figure 1-1)', () => {
    expect(left).toEqual(['PA2', 'PD0', 'PD1', 'PA1', 'PA0', 'PD2', 'PD3', 'PD4', 'PD5', 'GND']);
    expect(right).toEqual(['VCC', 'PB7', 'PB6', 'PB5', 'PB4', 'PB3', 'PB2', 'PB1', 'PB0', 'PD6']);
  });
  it('labels carry the pin number and alternate functions', () => {
    expect(byId('PD0').label).toMatch(/^2 .*RXD/); expect(byId('PB7').label).toMatch(/^19 .*SCK/); expect(byId('PA2').label).toMatch(/^1 .*RESET/); expect(byId('VCC').label).toMatch(/^20 /);
  });
  it('has no ADC pins (the chip has no ADC; the attiny84 layout typed PA0-PA7 adc)', () => {
    expect(b.pins.filter((p) => p.type === 'adc' || p.adcChannel !== undefined)).toEqual([]);
  });
  it('UART PD0 RXD / PD1 TXD, USI PB5 SDA / PB7 SCL, PB6 MISO, PWM on OC0A PB2, OC1A PB3, OC1B PB4, OC0B PD5', () => {
    expect([byId('PD0').type, byId('PD1').type]).toEqual(['uart_rx', 'uart_tx']);
    expect([byId('PB5').type, byId('PB7').type, byId('PB6').type]).toEqual(['i2c_sda', 'i2c_scl', 'spi_miso']);
    for (const id of ['PB2', 'PB3', 'PB4', 'PD5']) expect(byId(id).type).toBe('pwm');
  });
  it('every I/O pin has its AVR port and bit, 18 I/O pins in all', () => {
    const io = b.pins.filter((p) => p.avrPort);
    expect(io).toHaveLength(18);
    for (const p of io) expect(p.id).toBe(`P${p.avrPort}${p.avrBit}`);
  });
});

describe('saved projects wired to attiny84-layout pins on the ATtiny2313A', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'attiny2313-dip20', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it.each(['PA3', 'PA6', 'PA7'])('a wire on removed pin %s is kept with one note; PA0, PB3, VCC and GND load clean', (pin) => {
    const r = mk(pin);
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['PA0', 'PB3', 'VCC', 'GND', 'PD6']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

describe('ATtiny2313A behaviour', () => {
  it('digitalWrite on PB0 (8) is seen on a jumpered PB1 (9), and a pin the chip lacks gives no pin match', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'attiny2313-dip20', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(9600); pinMode(8, OUTPUT); pinMode(9, INPUT); digitalWrite(8, HIGH); delay(30); Serial.println(digitalRead(9)); }\nvoid loop(){}' }] },
      components: [], wires: [{ id: 'j', from: { nodeId: 'b', pinId: 'PB0' }, to: { nodeId: 'b', pinId: 'PB1' } }] } as any);
    for (let i = 0; i < 25; i++) e.step(20);
    expect((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').trim()).toBe('1');
  });
});

describe('ATtiny2313A simulator numbers and the missing LED', () => {
  const NUM: Record<string, number> = { PA0: 0, PA1: 1, PA2: 2, PB0: 8, PB1: 9, PB2: 10, PB3: 11, PB4: 12, PB5: 13, PB6: 14, PB7: 15, PD0: 16, PD1: 17, PD2: 18, PD3: 19, PD4: 20, PD5: 21, PD6: 22 };
  it('all 18 I/O pins have their documented simulator number (port order: PA 0-, PB 8-, PD 16-)', () => {
    for (const [id, n] of Object.entries(NUM)) expect(byId(id).gpioNumber).toBe(n);
    expect(b.pins.filter((p) => p.gpioNumber !== undefined)).toHaveLength(18);
  });
  it('the chip has no on-board LED: no builtInLedGpio and the spec says there is none', () => {
    expect(b.builtInLedGpio).toBeUndefined();
    expect(String((b.specs as Record<string, string>)['On-board LED'])).toMatch(/none.*LED_BUILTIN.*notice/);
  });
  it('LED_BUILTIN in a sketch gives the no-on-board-LED notice and does not alias PB5', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'attiny2313-dip20', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(LED_BUILTIN); }\nvoid loop(){}' }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 10; i++) e.step(20);
    const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? '')).join('|');
    expect(notes).toMatch(/no on-board LED/i);
    expect((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').trim()).toBe('-1');
  });
});
