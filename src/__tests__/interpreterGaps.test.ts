import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function esp(code: string, components: TcsProject['components'] = [], wires: TcsWire[] = []): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Interpreter check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires,
  };
}
const run = (p: TcsProject, ms = 200) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return e.getSerialLogs().esp ?? '';
};
const printf = (fmt: string, ...args: string[]) =>
  run(esp(`void setup(){ Serial.begin(115200); Serial.printf("${fmt}|", ${args.join(', ')}); } void loop(){}`)).replace(/\r?\n/g, '').split('|')[0];

describe('printf follows C formatting', () => {
  it('zero pad, width, left align, precision', () => {
    expect(printf('%02d', '7')).toBe('07');
    expect(printf('%04d-%02d', '2026', '3')).toBe('2026-03');
    expect(printf('%5d', '42')).toBe('   42');
    expect(printf('%-4d', '5')).toBe('5   ');
    expect(printf('%5.1f', '3.14159')).toBe('  3.1');
    expect(printf('%.3f', '2')).toBe('2.000');
    expect(printf('%f', '1.5')).toBe('1.500000');
    expect(printf('%+d', '5')).toBe('+5');
  });
  it('hex, char, string, percent', () => {
    expect(printf('%02X', '10')).toBe('0A');
    expect(printf('%x', '255')).toBe('ff');
    expect(printf('%c', '65')).toBe('A');
    expect(printf('%5s', '"ab"')).toBe('   ab');
    expect(printf('100%%')).toBe('100%');
    expect(printf('%lu ms', '1234')).toBe('1234 ms');
  });
});

describe('INPUT_PULLUP reads HIGH on the very first read', () => {
  const code = 'void setup(){ Serial.begin(115200); pinMode(4, INPUT_PULLUP); Serial.println(digitalRead(4)); pinMode(5, INPUT_PULLUP); Serial.println(digitalRead(5)); } void loop(){}';
  it('an open pin reads 1 and a pin held to GND by a pressed button reads 0 immediately', () => {
    const open = run(esp(code, [{ id: 'btn', kind: 'pushbutton', x: 300, y: 0, props: { pressed: false } }], [w('a', ['esp', 'GPIO4'], ['btn', 'A']), w('b', ['btn', 'B'], ['esp', 'GND'])]));
    expect(open.split(/\r?\n/).filter(Boolean)).toEqual(['1', '1']);
    const pressed = run(esp(code, [{ id: 'btn', kind: 'pushbutton', x: 300, y: 0, props: { pressed: true } }], [w('a', ['esp', 'GPIO4'], ['btn', 'A']), w('b', ['btn', 'B'], ['esp', 'GND'])]));
    expect(pressed.split(/\r?\n/).filter(Boolean)).toEqual(['0', '1']);
  });
});

describe('PN532 readPassiveTargetID fills the UID buffer', () => {
  const code = `#include <Adafruit_PN532.h>
Adafruit_PN532 nfc(-1, -1);
void setup(){ Serial.begin(115200); nfc.begin(); nfc.getFirmwareVersion(); nfc.SAMConfig(); }
void loop(){
  uint8_t uid[7]; uint8_t len = 0;
  if (nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &len)) {
    Serial.printf("len=%d", len);
    for (int i = 0; i < len; i++) Serial.printf(" %02X", uid[i]);
    Serial.println();
  }
  delay(500);
}`;
  it('reports the UID length and bytes of the card set on the reader', () => {
    const out = run(esp(code, [{ id: 'nfc', kind: 'pn532-nfc', x: 300, y: 0, props: { cardPresent: true, cardUid: '04:5B:2C:6A:91:4E:80' } }],
      [w('a', ['esp', '3V3'], ['nfc', 'VCC']), w('b', ['esp', 'GND'], ['nfc', 'GND']), w('c', ['esp', 'GPIO21'], ['nfc', 'SDA']), w('d', ['esp', 'GPIO22'], ['nfc', 'SCL'])]), 300);
    expect(out).toContain('len=7 04 5B 2C 6A 91 4E 80');
  });
});

describe('the pull-up refresh solve is safe next to behavioral (SDK) parts', () => {
  it('does not clone live behavior instances and leaves them untouched', () => {
    const code = 'void setup(){ Serial.begin(115200); } void loop(){ pinMode(4, INPUT_PULLUP); Serial.println(digitalRead(4)); delay(10); }';
    const e = new SimulationEngine(esp(code));
    let steps = 0;
    const live = { step: () => { steps++; }, notCloneable: () => 1 };
    (e as unknown as { spiceMem: { behaviors: Record<string, unknown> } }).spiceMem.behaviors.part1 = live;
    expect(() => { for (let i = 0; i < 5; i++) e.step(20); }).not.toThrow();
    expect(e.getSerialLogs().esp).toContain("1");
    // The scratch memory used by the refresh solve must be cloneable and must not carry the live instance.
    const scratch = (e as unknown as { scratchSpiceMemory: () => { behaviors: Record<string, unknown> } }).scratchSpiceMemory();
    expect(scratch.behaviors).toEqual({});
    expect(() => structuredClone(scratch)).not.toThrow();
    expect((e as unknown as { spiceMem: { behaviors: Record<string, unknown> } }).spiceMem.behaviors.part1).toBe(live);
    expect(steps).toBe(0);
  });
});
