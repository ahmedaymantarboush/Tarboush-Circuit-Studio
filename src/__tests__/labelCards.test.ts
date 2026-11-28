// Every part whose card says visual-only (no simulated behaviour; I2C parts answer an address probe only) is checked against the code:
// the card lists the catalog's pin ids, the classifier agrees the part has no model, and an ACK-only part really answers a scan at the
// catalog address only when SDA and SCL are wired.
import { readdirSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage } from '../catalog/partCoverage';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

const dir = `${__dirname}/../../docs/validation`;
const cards = new Map<string, string>();
for (const f of readdirSync(dir)) if (f.endsWith('.md')) cards.set(f.replace(/\.md$/, ''), readFileSync(`${dir}/${f}`, 'utf8'));
const label = (t: string) => /^## Accuracy label\s*\n+\s*`?([a-z-]+)`?/m.exec(t)?.[1];

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const SCAN = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } }
  Serial.println("done"); }
void loop() {}`;
function scan(kind: string, pins: string[], sda: boolean, power = true): string {
  const vcc = ['VCC', 'VDD', 'VIN'].find((p) => pins.includes(p))!;
  const gnd = ['GND', 'VSS'].find((p) => pins.includes(p))!;
  const p: TcsProject = {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: SCAN }] },
    components: [{ id: 'dev', kind, x: 300, y: 0 }, { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 }],
    wires: [...(sda ? [w('w1', ['uno', 'A4'], ['dev', 'SDA'])] : []), w('w2', ['uno', 'A5'], ['dev', 'SCL']), ...(power ? [w('w3', ['v5', 'OUT'], ['dev', vcc])] : []), w('w4', ['gnd', 'GND'], ['dev', gnd])],
  } as unknown as TcsProject;
  const e = new SimulationEngine(p);
  for (let i = 0; i < 15; i++) e.step(20);
  return e.getSerialLogs().uno ?? '';
}

// Cards written for this check carry the catalog name line; the older hand-written visual-only cards have their own structure.
const visualCards = COMPONENT_CATALOG.filter((c) => label(cards.get(c.kind) ?? '') === 'visual-only' && (cards.get(c.kind) ?? '').includes('- Catalog name and part number:') && ['visual', 'ack-only'].includes(partCoverage(c as never).level));

describe('visual-only cards match the code', () => {
  it('there are visual-only cards to check, and every part the classifier calls visual or ack-only has a card whose label is visual-only', () => {
    expect(visualCards.length).toBeGreaterThan(0);
    const weak = COMPONENT_CATALOG.filter((c) => ['visual', 'ack-only'].includes(partCoverage(c as never).level));
    for (const c of weak) expect(label(cards.get(c.kind) ?? ''), c.kind).toBe('visual-only');
  });
  for (const c of visualCards) {
    const level = partCoverage(c as never).level;
    it(`${c.kind} card: visual-only, pins match the catalog, classifier level is ${level}`, () => {
      const text = cards.get(c.kind)!;
      const ids = c.pins.map((p) => p.id);
      const line = /^- Pins in the catalog: (.*?)\. The ids are/m.exec(text)![1];
      if (ids.length > 40) expect(line).toBe(`${ids.length} pins, ${ids[0]} to ${ids[ids.length - 1]}`);
      else expect(line.split(', ')).toEqual(ids);
      expect(text).toMatch(new RegExp(`Catalog kind: \`${c.kind}\``));
      if (level === 'ack-only') expect(text).toContain(`0x${(c.i2cAddress ?? 0).toString(16).padStart(2, '0')}`);
      else expect(text).not.toMatch(/I2C address probe/);
    });
    if (level === 'ack-only') {
      it(`${c.kind}: an I2C scanner finds 0x${(c.i2cAddress ?? 0).toString(16).padStart(2, '0')} with SDA and SCL wired and not with SDA unwired or the supply pin unwired`, () => {
        const ids = c.pins.map((p) => p.id);
        const hex = `found 0x${(c.i2cAddress ?? 0).toString(16).toUpperCase()}`;
        expect(scan(c.kind, ids, true)).toContain(hex);
        expect(scan(c.kind, ids, false)).not.toContain('found');
        expect(scan(c.kind, ids, true, false)).not.toContain('found');
      });
    }
  }
});

describe('mfrc522-rfid card matches the code', () => {
  const c = COMPONENT_CATALOG.find((p) => p.kind === 'mfrc522-rfid')!;
  it('mfrc522-rfid card: generic-model, pins match the catalog, classifier level is firmware-api', () => {
    const text = cards.get('mfrc522-rfid')!;
    expect(label(text)).toBe('generic-model');
    expect(/^- Pins in the catalog: (.*?)\. The ids are/m.exec(text)![1].split(', ')).toEqual(c.pins.map((p) => p.id));
    expect(partCoverage(c as never).level).toBe('firmware-api');
    expect(text).toContain('Sim notice');
    expect(text).toContain('SDA on the sketch');
    expect(text).toContain('UNVERIFIED');
    expect(text).not.toMatch(/not checked|does not read the SPI pins/i);
    expect(text).not.toMatch(/nothing reads this part|Nothing in the simulator reads/i);
  });
});
