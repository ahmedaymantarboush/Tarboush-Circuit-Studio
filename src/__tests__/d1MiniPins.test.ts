// WEMOS D1 mini header and behaviour. Sources opened 2026-11-27:
//  - LOLIN D1 mini v3.1.0 page https://docs.wemos.cc/en/latest/d1/d1_mini_3.1.0.html (Pin table: TX RX A0 D0..D8 G 5V 3V3 RST, D0 GPIO16, D1 GPIO5 SCL, D2 GPIO4 SDA,
//    D3 GPIO0, D4 GPIO2 BUILTIN_LED, D5 GPIO14 SCK, D6 GPIO12 MISO, D7 GPIO13 MOSI, D8 GPIO15 SS; "11 digital IO", "1 analog input (3.2V max input)").
//  - WEMOS D1 mini schematic V3.0.0 https://docs.wemos.cc/en/latest/_static/files/sch_d1_mini_v3.0.0.pdf, header P1 (pin 1..8 RST A0 D0 D5 D6 D7 D8 3V3, pin 16..9 TX RX D1 D2 D3 D4 GND 5V).
// It had the NodeMCU layout (GPIO9, GPIO10, RSV, EN pins the D1 mini does not have). UNVERIFIED: v3.1.0 schematic (link serves an HTML page), revisions V2.2.0/V2.3.0.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { SimulationEngine } from '../simulation/simulationEngine';

const KIND = 'wemos-d1-mini';
const def = MCU_CATALOG.find((b) => b.kind === KIND)!;
const col = (s: 'left' | 'right') => def.pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = [], kind = KIND) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('D1 mini header (schematic V3.0.0 P1)', () => {
  it('left edge from the top: RST A0 D0 D5 D6 D7 D8 3V3', () => {
    expect(col('left').map((p) => p.label.split(/[ /]/)[0])).toEqual(['RST', 'A0', 'D0', 'D5', 'D6', 'D7', 'D8', '3V3']);
  });
  it('right edge: TX RX D1 D2 D3 D4 GND 5V', () => {
    expect(col('right').map((p) => p.label.split(/[ /]/)[0])).toEqual(['TX', 'RX', 'D1', 'D2', 'D3', 'D4', 'GND', '5V']);
  });
  it('GPIO numbers follow the v3.1.0 pin table, and there are exactly 11 digital IO plus A0', () => {
    const g = (l: string) => def.pins.find((p) => p.label.split(/[ /]/)[0] === l)!.gpioNumber;
    expect(['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'TX', 'RX'].map(g)).toEqual([16, 5, 4, 0, 2, 14, 12, 13, 15, 1, 3]);
    expect(def.pins.filter((p) => p.gpioNumber !== undefined && p.type !== 'adc')).toHaveLength(11);
  });
  it('has no GPIO9, GPIO10, RSV or EN pin (they are not on the board)', () => {
    const ids = def.pins.map((p) => p.id);
    for (const bad of ['GPIO9', 'GPIO10', 'RSV', 'EN']) expect(ids).not.toContain(bad);
    expect(def.pins).toHaveLength(16);
  });
  it('bus pin types: D1 SCL, D2 SDA, D5 SCK, D6 MISO, D7 MOSI, D8 CS, RX, TX; the 5V pin is a supply', () => {
    const t = (l: string) => def.pins.find((p) => p.label.split(/[ /]/)[0] === l)!.type;
    expect([t('D1'), t('D2'), t('D5'), t('D6'), t('D7'), t('D8'), t('RX'), t('TX'), t('5V')]).toEqual(['i2c_scl', 'i2c_sda', 'spi_sck', 'spi_miso', 'spi_mosi', 'spi_cs', 'uart_rx', 'uart_tx', 'vcc']);
  });
  it('the NodeMCU keeps its own layout (its pins are untouched)', () => {
    const n = MCU_CATALOG.find((b) => b.kind === 'esp8266-nodemcu')!;
    expect(n.pins.map((p) => p.id)).toEqual(expect.arrayContaining(['GPIO9', 'GPIO10', 'RSV', 'EN']));
  });
});

describe('D1 mini behaviour that worked on the NodeMCU layout still works (regression guard)', () => {
  it('analogRead(A0) reads a pot wired to A0', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A0'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBe(527); // changed from 505..518: R1 220k / R2 100k divider and 1.0 V ADC range modelled (nodemcuAdcDivider.test.ts)
  });
  it('an I2C scan finds a DS3231 on D2 (SDA, GPIO4) / D1 (SCL, GPIO5)', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO4'], ['dev', 'SDA']), wire('w2', ['b', 'GPIO5'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial prints (UART on TX/RX)', () => {
    expect(run('void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('analogWrite(5, 1023) drives D1 high and digitalWrite(4, LOW) drives D2 low', () => {
    const { e } = run('void setup(){ pinMode(5, OUTPUT); analogWrite(5, 1023); pinMode(4, OUTPUT); digitalWrite(4, LOW); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO5'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'GPIO4'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GPIO5']).toBeGreaterThan(2.5); expect(v['b:GPIO4'] ?? 0).toBeLessThan(0.5);
  });
  // SPI: the Arduino runtime does not implement SPI.transfer on any board (unknownMethod.test.ts), so there is no SPI behaviour to guard; the spi_* pin types are checked above.
});

describe('saved projects wired to the pins the D1 mini does not have', () => {
  const load = (pins: string[]) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: pins.map((p, i) => ({ id: `w${i}`, from: { nodeId: 'b', pinId: p }, to: { nodeId: 'l1', pinId: 'A' } })),
  })));
  const notes = (r: { diagnostics: string[] }) => r.diagnostics.filter((d) => d.includes('does not have'));
  it('wires on GPIO9, GPIO10, RSV and EN are kept and each is named in English and Arabic', () => {
    const r = load(['GPIO9', 'GPIO10', 'RSV', 'EN']);
    expect(r.project.wires).toHaveLength(4);
    const n = notes(r);
    expect(n).toHaveLength(4);
    ['GPIO9', 'GPIO10', 'RSV', 'EN'].forEach((p, i) => { expect(n[i]).toContain(`"w${i}"`); expect(n[i]).toContain(p); expect(n[i]).toContain('السلك'); });
  });
  it('wires on pins it still has (including VIN, now the 5V pin) give no note', () => {
    expect(notes(load(['A0', 'GPIO16', 'GPIO5', 'GPIO4', 'GPIO0', 'GPIO2', 'GPIO14', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO1', 'GPIO3', 'GND', '3V3', 'RST', 'VIN']))).toEqual([]);
  });
  it('the 5V pin keeps the id VIN so saved wires stay connected', () => {
    expect(def.pins.find((p) => p.id === 'VIN')!.label).toContain('5V');
  });
});

describe('D1 mini supply pins through the solver', () => {
  const v = (pin: string) => {
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'd1', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
    return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
  };
  it('3V3 is 3.3 V and the 5V pin (id VIN) is 5 V', () => {
    expect(v('3V3')).toBeCloseTo(3.3, 1);
    expect(v('VIN')).toBeCloseTo(5, 1);
  });
});

describe('D1 mini card', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/wemos-d1-mini.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('exists, names the label, the sources (in the ledger) and the UNVERIFIED items', () => {
    expect(card).toContain('`generic-model`');
    for (const u of ['https://docs.wemos.cc/en/latest/d1/d1_mini_3.1.0.html', 'https://docs.wemos.cc/en/latest/_static/files/sch_d1_mini_v3.0.0.pdf']) { expect(card).toContain(u); expect(ledger).toContain(u); }
    expect(card).toMatch(/UNVERIFIED: revisions V2\.3\.0 and V2\.2\.0/);
  });
});
