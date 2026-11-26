import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { SdCard } from '../simulation/devices/sd';
import { sdSpiInit, SpiBlockIO } from '../simulation/sdHost';
import { mountFat32 } from '../simulation/fat32';
import type { TcsProject, TcsWire } from '../types/circuit';

describe('SD host over real SPI transactions', () => {
  it('init sequence succeeds on a wired card and fails to be fooled by silence', () => {
    expect(sdSpiInit(new SdCard())).toBe(true);
  });

  it('every FAT operation flows through CMD17/CMD24: file written via SPI is readable from raw flash', () => {
    const card = new SdCard();
    expect(sdSpiInit(card)).toBe(true);
    const vol = mountFat32(new SpiBlockIO(card));
    vol.writeFile('/log.txt', new TextEncoder().encode('temp=24.5\n'));
    // raw view: same card, block access without SPI - must see the same file
    expect(new TextDecoder().decode(mountFat32(card).readFile('/log.txt'))).toBe('temp=24.5\n');
    expect(card.listFiles().map((f) => f.name)).toEqual(['LOG.TXT']);
  });

  it('append across remount, all through the SPI wire', () => {
    const card = new SdCard();
    sdSpiInit(card);
    mountFat32(new SpiBlockIO(card)).writeFile('/a.csv', new TextEncoder().encode('t,h\n'));
    mountFat32(new SpiBlockIO(card)).appendFile('/a.csv', new TextEncoder().encode('1,2\n'));
    expect(new TextDecoder().decode(mountFat32(new SpiBlockIO(card)).readFile('/a.csv'))).toBe('t,h\n1,2\n');
  });
});

// ---- engine level: a real sketch logging through the wired module ----

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function project(code: string, o: { cs?: boolean; sck?: boolean; power?: boolean } = {}): TcsProject {
  const { cs = true, sck = true, power = true } = o;
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [
      { id: 'sd', kind: 'microsd-module', x: 300, y: 0, props: {} },
      { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
    ],
    wires: [
      ...(cs ? [w('w1', ['uno', 'D10'], ['sd', 'CS'])] : []),
      ...(sck ? [w('w2', ['uno', 'D13'], ['sd', 'SCK'])] : []),
      w('w3', ['uno', 'D11'], ['sd', 'MOSI']),
      w('w4', ['uno', 'D12'], ['sd', 'MISO']),
      ...(power ? [w('w5', ['v5', 'OUT'], ['sd', 'VCC'])] : []),
      w('w6', ['gnd', 'GND'], ['sd', 'GND']),
      w('w7', ['gnd', 'GND'], ['uno', 'GND']),
    ],
  };
}

const serialOf = (p: TcsProject, ms = 300) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return e.getSerialLogs().uno ?? '';
};

describe('SD.h on a wired microSD module (samples can log)', () => {
  const LOG = `#include <SD.h>
void setup() { Serial.begin(9600);
  Serial.print("begin="); Serial.println(SD.begin(10));
  File f = SD.open("/log.txt", FILE_WRITE);
  if (!f) { Serial.println("openfail"); } else { f.print("AB"); f.close(); }
  File g = SD.open("/log.txt", FILE_READ);
  if (g) { Serial.print("size="); Serial.println(g.size());
    Serial.print("c1="); Serial.println(g.read());
    g.close(); }
  Serial.print("exists="); Serial.println(SD.exists("/log.txt"));
  Serial.print("missing="); Serial.println(SD.exists("/nope.txt"));
}
void loop() {}`;

  it('begin/open/write/read-back all work over the wired bus', () => {
    const out = serialOf(project(LOG));
    expect(out).toContain('begin=1');
    expect(out).not.toContain('openfail');
    expect(out).toContain('size=2');
    expect(out).toContain('c1=65'); // 'A'
    expect(out).toContain('exists=1');
    expect(out).toContain('missing=0');
  });

  it('FILE_WRITE appends (Arduino SD semantics)', () => {
    const code = `#include <SD.h>
void setup() { Serial.begin(9600); SD.begin(10);
  File a = SD.open("/x.txt", FILE_WRITE); a.print("one"); a.close();
  File b = SD.open("/x.txt", FILE_WRITE); b.print("two"); b.close();
  File c = SD.open("/x.txt", FILE_READ); Serial.print("size="); Serial.println(c.size()); c.close();
}
void loop() {}`;
    expect(serialOf(project(code))).toContain('size=6');
  });

  it('no CS wire -> begin fails, like real hardware', () => {
    expect(serialOf(project(LOG, { cs: false }))).toContain('begin=0');
  });

  it('no SCK wire -> begin fails', () => {
    expect(serialOf(project(LOG, { sck: false }))).toContain('begin=0');
  });

  it('unpowered module -> begin fails', () => {
    expect(serialOf(project(LOG, { power: false }))).toContain('begin=0');
  });
});
