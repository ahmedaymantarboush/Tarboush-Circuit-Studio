// Seeed Studio XIAO family: header order, ADC channels, on-board LED and the vendor caveats.
// Sources opened 2026-11-27 (all listed in docs/ledgers/sources.json):
//  - Seeed wiki XIAO ESP32C3 getting started, pin table (D0 GPIO2 ADC1_CH2 ... D3 GPIO5 ADC2_CH0, D6 GPIO21 U0TXD, D10 GPIO10 FSPICS0;
//    "GPIO2, GPIO8 and GPIO9 ... are Strapping Pins"; "A3(GP105) uses ADC2, which may become inoperative"; "there is no LED_BUILTIN available for the XIAO ESP32C3").
//  - Seeed XIAO ESP32-C3 pinout sheet (front): D0..D6 GPIO2 3 4 5 6 7 21, VBUS GND 3.3V-OUT D10 D9 D8 D7 GPIO10 9 8 20, CHARGE_LED only, no user LED.
//  - Seeed wiki XIAO ESP32-S3 getting started, pin table (D0 GPIO1 ... D5 GPIO6, D6 GPIO43, D7 GPIO44, D8 GPIO7 SCK, D9 GPIO8 MISO, D10 GPIO9 MOSI,
//    D11 GPIO42, D12 GPIO41 on the Sense/Plus B2B connector, USER_LED GPIO21) and the Sense camera/SD tables.
//  - Seeed XIAO ESP32-S3 pinout sheet (front): D0..D10 marked ADC1/A0..A10; D4 I2C_SDA, D5 I2C_SCL; USER_LED GPIO21.
//  - Seeed wiki XIAO ESP32-C6 getting started, pin table (D0 GPIO0 ADC ... D3 GPIO21 SDIO_DATA1, D4 GPIO22, D5 GPIO23, D6 GPIO16, D7 GPIO17,
//    D8 GPIO19, D9 GPIO20, D10 GPIO18, User Light GPIO15, RF switch GPIO14/GPIO3).
//  - Seeed XIAO ESP32-C6 pinout sheet (front) and the XIAO RP2040 pinout sheet (front): D0..D3 = GPIO26..29 (A0..A3), RGB-R/G/B = GPIO17/16/25,
//    RGB LED data GPIO12, RUN = reset, BOOT = QSPI_CSN.
//  - Espressif ESP32-C3, ESP32-S3 and ESP32-C6 datasheets, pin overview tables: ADC1 channel of each GPIO (C3 GPIO2/3/4/5 = ADC1_CH2/3/4 and ADC2_CH0;
//    S3 GPIO1..GPIO10 = ADC1_CH0..CH9; C6 GPIO0..GPIO6 = ADC1_CH0..CH6) and the C3 strapping pins GPIO2, GPIO8, GPIO9.
// UNVERIFIED: the Sense B2B connector, the camera and microSD wiring and the back-side JTAG pads are not modelled (no header pin).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { SimulationEngine } from '../simulation/simulationEngine';

const defOf = (k: string) => MCU_CATALOG.find((b) => b.kind === k)!;
const col = (k: string, s: 'left' | 'right') => defOf(k).pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset);
const gpioOf = (k: string, s: 'left' | 'right') => col(k, s).map((p) => (p.gpioNumber !== undefined ? p.gpioNumber : p.label));
const note = (k: string, g: number) => String(defOf(k).pins.find((p) => p.gpioNumber === g)?.strappingNote ?? '');
const spec = (k: string, key: string) => String(defOf(k).specs[key] ?? '');
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });

function run(kind: string, code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

// The 14 castellated pads: D0-D6 down the left edge, 5V GND 3V3 D10 D9 D8 D7 down the right edge, USB at the top.
const HEADERS: Array<[kind: string, left: Array<number | string>, right: Array<number | string>]> = [
  ['xiao-esp32c3', [2, 3, 4, 5, 6, 7, 21], ['5V', 'GND', '3V3', 10, 9, 8, 20]],
  ['xiao-esp32-s3', [1, 2, 3, 4, 5, 6, 43], ['5V', 'GND', '3V3', 9, 8, 7, 44]],
  ['xiao-esp32-c6', [0, 1, 2, 21, 22, 23, 16], ['5V', 'GND', '3V3', 18, 20, 19, 17]],
  ['xiao-rp2040', [26, 27, 28, 29, 6, 7, 0], ['5V', 'GND', '3V3', 3, 4, 2, 1]],
];

describe.each(HEADERS)('%s header (Seeed pinout sheet)', (kind, left, right) => {
  it('left edge D0..D6 in order', () => { expect(gpioOf(kind, 'left')).toEqual(left); });
  it('right edge 5V GND 3V3 then D10 D9 D8 D7 in order', () => { expect(gpioOf(kind, 'right')).toEqual(right); });
  it('14 pads, and the ids the saved projects already use are unchanged', () => {
    expect(defOf(kind).pins).toHaveLength(14);
    expect(defOf(kind).pins.map((p) => p.id).sort()).toEqual(
      ['5V', 'GND', '3V3', ...(left as number[]).map((g) => `GPIO${g}`), ...(right.filter((x) => typeof x === 'number') as number[]).map((g) => `GPIO${g}`)].sort());
  });
});

describe('XIAO ESP32-C3: analog pins, strapping pins and the missing user LED', () => {
  const k = 'xiao-esp32c3';
  it('ADC channels: D0-D2 are ADC1 channels 2, 3 and 4; D3 is ADC2 channel 0, stored as 10 (10 plus the channel, ESP-IDF table)', () => {
    const got: Record<number, number> = {};
    for (const p of defOf(k).pins) if (p.adcChannel !== undefined) got[p.gpioNumber!] = p.adcChannel;
    expect(got).toEqual({ 2: 2, 3: 3, 4: 4, 5: 10 });
  });
  it('the board has no user LED: the Seeed wiki says there is no LED_BUILTIN and the pinout sheet shows only CHARGE_LED', () => {
    expect(defOf(k).builtInLedGpio).toBeUndefined();
  });
  it('a sketch that writes LED_BUILTIN drives nothing on D8/GPIO8 (the pin the catalog used to call the LED) and prints -1', () => {
    const { e, out } = run(k, 'void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(LED_BUILTIN); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO8'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GPIO8'] ?? 0).toBeLessThan(0.5);
    expect(out.trim()).toBe('-1');
  });
  it('the strapping notes say exactly what the datasheet says: GPIO9 LOW at reset = download, GPIO8 HIGH for download and ROM messages, GPIO2 not a boot-mode pin (Table 3-3 and note 2)', () => {
    expect(note(k, 9)).toBe('Boot strapping pin: LOW at reset enters download mode');
    expect(note(k, 8)).toBe('Strapping pin: must be HIGH to enter download mode; also controls ROM messages');
    expect(note(k, 2)).toBe('Strapping pin: does not pick the boot mode, but pull it up (datasheet Table 3-3 note 2)');
  });
  it('no other C3 pad claims to be a strapping pin', () => {
    for (const p of defOf(k).pins) if (![2, 8, 9].includes(p.gpioNumber as number)) expect(p.strappingNote).toBeUndefined();
  });
  it('the pin table warns that D3 is on ADC2 (unusable while Wi-Fi is on)', () => {
    expect(spec(k, 'Pinout source')).toMatch(/ADC2/);
  });
});

describe('XIAO ESP32-S3: every analog pad has its ADC1 channel', () => {
  const k = 'xiao-esp32-s3';
  it('D0..D5 and D8..D10 are ADC1 channels 0..8 (ESP32-S3 datasheet pin overview)', () => {
    const got: Record<number, number> = {};
    for (const p of defOf(k).pins) if (p.adcChannel !== undefined) got[p.gpioNumber!] = p.adcChannel;
    expect(got).toEqual({ 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8 });
  });
  it('analogRead(7) reads a pot on D8 (it returned 0 with a notice before the ADC channels were declared)', () => {
    const { out } = run(k, 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(7)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO7'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('analogRead(9) reads a pot on D10', () => {
    const { out } = run(k, 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(9)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO9'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('the user LED is GPIO21 (not on the header) and LED_BUILTIN reads back the level it drives', () => {
    expect(defOf(k).builtInLedGpio).toBe(21);
    expect(defOf(k).pins.some((p) => p.gpioNumber === 21)).toBe(false);
    const { out } = run(k, 'void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); digitalWrite(LED_BUILTIN, LOW); Serial.println(digitalRead(LED_BUILTIN)); }\nvoid loop(){}');
    expect(out.trim().split(/\r?\n/)).toEqual(['1', '0']);
  });
});

describe('XIAO ESP32-C6 and XIAO RP2040 analog pins and user LED', () => {
  it('XIAO ESP32-C6: D0-D2 are ADC1 channels 0-2, D3 (GPIO21) is digital, user LED GPIO15', () => {
    const got: Record<number, number> = {};
    for (const p of defOf('xiao-esp32-c6').pins) if (p.adcChannel !== undefined) got[p.gpioNumber!] = p.adcChannel;
    expect(got).toEqual({ 0: 0, 1: 1, 2: 2 });
    expect(defOf('xiao-esp32-c6').builtInLedGpio).toBe(15);
  });
  it('XIAO RP2040: D0-D3 are ADC channels 0-3 on GPIO26-29, LED_BUILTIN is GPIO25 (the blue channel of the RGB LED, not on the header)', () => {
    const got: Record<number, number> = {};
    for (const p of defOf('xiao-rp2040').pins) if (p.adcChannel !== undefined) got[p.gpioNumber!] = p.adcChannel;
    expect(got).toEqual({ 26: 0, 27: 1, 28: 2, 29: 3 });
    expect(defOf('xiao-rp2040').builtInLedGpio).toBe(25);
    expect(defOf('xiao-rp2040').pins.some((p) => p.gpioNumber === 25)).toBe(false);
    const { out } = run('xiao-rp2040', 'void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); }\nvoid loop(){}');
    expect(out.trim()).toBe('1');
  });
});

describe('XIAO behaviour that worked before the audit still works (regression guard)', () => {
  it.each(HEADERS)('%s: an I2C scan finds a DS3231 on D4 (SDA) / D5 (SCL)', (kind) => {
    const sda = defOf(kind).pins.find((p) => p.type === 'i2c_sda')!.id;
    const scl = defOf(kind).pins.find((p) => p.type === 'i2c_scl')!.id;
    const { out } = run(kind, '#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', sda], ['dev', 'SDA']), wire('w2', ['b', scl], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it.each(HEADERS)('%s: Serial prints on the UART pads', (kind) => {
    expect(run(kind, 'void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it.each(HEADERS)('%s: 3V3 is 3.3 V and 5V is 5 V through the solver', (kind) => {
    const v = (pin: string) => {
      const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'x', activeBoardId: 'b',
        boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
        fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
        wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
      return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
    };
    expect(v('3V3')).toBeCloseTo(3.3, 1);
    expect(v('5V')).toBeCloseTo(5, 1);
  });
  it.each(HEADERS)('%s: a saved project keeps every wire (no pin id was renamed)', (kind) => {
    const ids = defOf(kind).pins.map((p) => p.id);
    const r = normalizeTcsProject(JSON.parse(JSON.stringify({
      format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
      wires: ids.map((p, i) => ({ id: `w${i}`, from: { nodeId: 'b', pinId: p }, to: { nodeId: 'l1', pinId: 'A' } })),
    })));
    expect(r.project.wires).toHaveLength(ids.length);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

describe('XIAO validation cards', () => {
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  const cardOf = (k: string) => readFileSync(`${__dirname}/../../docs/validation/boards/${k}.md`, 'utf8');
  const CASES: Array<[string, string[]]> = [
    ['xiao-esp32c3', ['https://wiki.seeedstudio.com/XIAO_ESP32C3_Getting_Started/', 'https://files.seeedstudio.com/wiki/XIAO_WiFi/XIAO_ESP32-C3_front_pinout.png', 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf']],
    ['xiao-esp32-s3', ['https://wiki.seeedstudio.com/xiao_esp32s3_getting_started/', 'https://files.seeedstudio.com/wiki/SeeedStudio-XIAO-ESP32S3/img/XIAO_ESP32-S3_front_pinout.png', 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf']],
    ['xiao-esp32-c6', ['https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/', 'https://files.seeedstudio.com/wiki/SeeedStudio-XIAO-ESP32C6/img/XIAO_ESP32-C6_front_pinout.png', 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf']],
    ['xiao-rp2040', ['https://wiki.seeedstudio.com/XIAO-RP2040/', 'https://files.seeedstudio.com/wiki/XIAO-RP2040/img/XIAO_RP2040_front_pinout.png', 'https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf']],
  ];
  it.each(CASES)('%s card names its label and its sources, and every source is in the ledger', (kind, urls) => {
    const card = cardOf(kind);
    expect(card).toContain('`generic-model`');
    for (const u of urls) { expect(card).toContain(u); expect(ledger).toContain(u); }
    expect(card).toMatch(/UNVERIFIED/);
  });
  it('the ESP32-C3 card says the board has no user LED', () => {
    expect(cardOf('xiao-esp32c3')).toMatch(/no user LED|no LED_BUILTIN/i);
  });
});

describe('XIAO source licences in the ledger', () => {
  const ledger = JSON.parse(readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8'));
  const entry = (u: string) => ledger.entries.find((e: any) => e.url === u)!;
  const SEEED = [
    'https://wiki.seeedstudio.com/XIAO_ESP32C3_Getting_Started/', 'https://files.seeedstudio.com/wiki/XIAO_WiFi/XIAO_ESP32-C3_front_pinout.png',
    'https://wiki.seeedstudio.com/xiao_esp32s3_getting_started/', 'https://files.seeedstudio.com/wiki/SeeedStudio-XIAO-ESP32S3/img/XIAO_ESP32-S3_front_pinout.png',
    'https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/', 'https://files.seeedstudio.com/wiki/SeeedStudio-XIAO-ESP32C6/img/XIAO_ESP32-C6_front_pinout.png',
    'https://wiki.seeedstudio.com/XIAO-RP2040/', 'https://files.seeedstudio.com/wiki/XIAO-RP2040/img/XIAO_RP2040_front_pinout.png',
  ];
  it('the Seeed wiki pages and pinout images are CC-BY-SA-4.0, reference only, never in the repo', () => {
    for (const u of SEEED) {
      const e = entry(u);
      expect(e.licence).toBe('CC-BY-SA-4.0');
      expect(e.use).toBe('idea-reference-only');
      expect(e.allowedInRepo).toBe(false);
      expect(e.notes).toContain('https://wiki.seeedstudio.com/License/');
    }
  });
  it('the Seeed wiki licence page is itself recorded', () => {
    expect(entry('https://wiki.seeedstudio.com/License/').licence).toBe('CC-BY-SA-4.0');
  });
  it('the RP2040 datasheet is CC-BY-ND-4.0 (page 2), reference only; the Espressif datasheets stay proprietary-own', () => {
    expect(entry('https://datasheets.raspberrypi.com/rp2040/rp2040-datasheet.pdf').licence).toBe('CC-BY-ND-4.0');
    for (const u of ['https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
      'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
      'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf']) expect(entry(u).licence).toBe('proprietary-own');
  });
});
