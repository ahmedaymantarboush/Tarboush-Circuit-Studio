// EEPROM: AVR EEPROM.h and the arduino-esp32 EEPROM emulation. Erased bytes read 255 (UNVERIFIED for ESP32 flash); sizes by chip.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string, globals = '') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Eeprom check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `#include <EEPROM.h>\n${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const uno = (b: string, g = '') => run('arduino-uno', b, g);
const esp = (b: string, g = '') => run('esp32-s3', b, g);

describe('EEPROM on Uno', () => {
  it('write then read, update, erased reads 255, length 1024', () => {
    expect(uno('Serial.println(EEPROM.read(10)); EEPROM.write(10, 42); Serial.println(EEPROM.read(10)); EEPROM.update(10, 43); Serial.println(EEPROM.read(10)); EEPROM.write(11, 300); Serial.println(EEPROM.read(11)); Serial.println(EEPROM.length());').out).toEqual(['255', '42', '43', '44', '1024']);
  });
  it('EEPROM[i] reads and writes, with compound assignment and ++', () => {
    expect(uno('EEPROM[3] = 7; EEPROM[3] += 5; EEPROM[3]++; Serial.println(EEPROM[3]); Serial.println(EEPROM.read(3));').out).toEqual(['13', '13']);
  });
  it('put and get of an int (2 bytes on Uno), a float and a char', () => {
    expect(uno('int a = 1234; EEPROM.put(0, a); int b = 0; EEPROM.get(0, b); Serial.println(b); Serial.println(EEPROM.read(0)); Serial.println(EEPROM.read(1)); float f = 3.5; EEPROM.put(10, f); float g = 0; EEPROM.get(10, g); Serial.println(g); char c = \'Z\'; EEPROM.put(20, c); char d = 0; EEPROM.get(20, d); Serial.println(d);').out).toEqual(['1234', '210', '4', '3.50', 'Z']);
  });
  it('negative int round trips and put of a literal', () => {
    expect(uno('int a = -2; EEPROM.put(0, a); int b = 0; EEPROM.get(0, b); Serial.println(b); EEPROM.put(4, 300); int c = 0; EEPROM.get(4, c); Serial.println(c);').out).toEqual(['-2', '300']);
  });
  it('an address past the end gives a loud notice and reads 0', () => {
    const r = uno('Serial.println(EEPROM.read(5000)); EEPROM.write(5000, 1);');
    expect(r.out).toEqual(['0']);
    expect(r.notices.some((n) => /EEPROM address 5000 is outside 0\.\.1023/.test(n))).toBe(true);
  });
});

describe('EEPROM on ESP32', () => {
  it('begin(size), write, commit, read', () => {
    expect(esp('Serial.println(EEPROM.begin(64)); EEPROM.write(5, 77); Serial.println(EEPROM.commit()); Serial.println(EEPROM.read(5)); Serial.println(EEPROM.length()); Serial.println(EEPROM.read(6));').out).toEqual(['1', '1', '77', '64', '255']);
  });
  it('ints are 4 bytes on ESP32', () => {
    expect(esp('EEPROM.begin(32); int a = 100000; EEPROM.put(0, a); int b = 0; EEPROM.get(0, b); Serial.println(b); Serial.println(EEPROM.read(2));').out).toEqual(['100000', '1']);
  });
  it('use before begin gives a loud notice, reads 0, writes are ignored', () => {
    const r = esp('EEPROM.write(0, 5); Serial.println(EEPROM.read(0));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.some((n) => /EEPROM used before EEPROM\.begin/.test(n))).toBe(true);
  });
  it('begin with a bad size returns 0 with a notice', () => {
    const r = esp('Serial.println(EEPROM.begin(5000));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.some((n) => /EEPROM\.begin\(5000\) failed/.test(n))).toBe(true);
  });
});

describe('EEPROM size per AVR chip', () => {
  it('Mega 4096, ATtiny85 512, ATtiny2313 128, Nano 1024', () => {
    expect(run('arduino-mega', 'Serial.println(EEPROM.length());').out).toEqual(['4096']);
    expect(run('attiny85-dip8', 'Serial.println(EEPROM.length());').out).toEqual(['512']);
    expect(run('attiny2313-dip20', 'Serial.println(EEPROM.length());').out).toEqual(['128']);
    expect(run('arduino-nano', 'Serial.println(EEPROM.length());').out).toEqual(['1024']);
  });
});
