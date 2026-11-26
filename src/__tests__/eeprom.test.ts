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
    const r = esp('Serial.println(EEPROM.begin(0));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.some((n) => /EEPROM\.begin\(0\) failed/.test(n))).toBe(true);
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

describe('EEPROM edges', () => {
  it('the last valid address works and exactly length is out of range (Uno 1023 / 1024)', () => {
    const r = uno('EEPROM.write(1023, 9); Serial.println(EEPROM.read(1023)); Serial.println(EEPROM.read(1024)); EEPROM.write(1024, 5);');
    expect(r.out).toEqual(['9', '0']);
    expect(r.notices.filter((n) => /outside 0\.\.1023/.test(n)).length).toBe(1);
    expect(uno('Serial.println(EEPROM.read(1023));').notices).toEqual([]);
    expect(uno('EEPROM.write(-1, 5);').notices.some((n) => /EEPROM address -1 is outside/.test(n))).toBe(true);
  });
  it('ESP32 last valid address is size-1', () => {
    const r = esp('EEPROM.begin(16); EEPROM.write(15, 7); Serial.println(EEPROM.read(15)); Serial.println(EEPROM.read(16));');
    expect(r.out).toEqual(['7', '0']);
    expect(r.notices.some((n) => /outside 0\.\.15/.test(n))).toBe(true);
  });
  it('write keeps the low byte: 256+5 stores 5, -1 stores 255', () => {
    expect(uno('EEPROM.write(0, 261); Serial.println(EEPROM.read(0)); EEPROM.write(1, -1); Serial.println(EEPROM.read(1));').out).toEqual(['5', '255']);
  });
  it('get wraps to the variable type: uint8_t, int8_t, unsigned int, int, byte', () => {
    expect(uno('EEPROM.write(0, 255); EEPROM.write(1, 255); uint8_t a = 0; int8_t b = 0; EEPROM.get(0, a); EEPROM.get(0, b); Serial.println(a); Serial.println(b); unsigned int c = 0; int d = 0; EEPROM.get(0, c); EEPROM.get(0, d); Serial.println(c); Serial.println(d); byte e = 0; EEPROM.get(0, e); Serial.println(e);').out)
      .toEqual(['255', '-1', '65535', '-1', '255']);
  });
  it('get into a char keeps the signedness of plain char (signed on AVR)', () => {
    expect(uno('EEPROM.write(0, 200); char c = 0; EEPROM.get(0, c); Serial.println((int)c);').out).toEqual(['-56']);
  });
  it('ESP32: length() is 0 until begin, then the size', () => {
    expect(esp('Serial.println(EEPROM.length()); EEPROM.begin(48); Serial.println(EEPROM.length());').out).toEqual(['0', '48']);
  });
  it('ESP32 begin accepts sizes above 4096 (arduino-esp32 EEPROM.cpp has no 4096 cap)', () => {
    expect(esp('Serial.println(EEPROM.begin(8000)); Serial.println(EEPROM.length());').out).toEqual(['1', '8000']);
  });
});

describe('EEPROM double and float widths', () => {
  it('ESP32 double is 8 bytes, float is 4', () => {
    const r = esp('EEPROM.begin(64); double d = 1.5; EEPROM.put(0, d); Serial.println(EEPROM.read(7)); Serial.println(EEPROM.read(6)); double e = 0; EEPROM.get(0, e); Serial.println(e); float f = 1.5; EEPROM.put(16, f); Serial.println(EEPROM.read(19)); Serial.println(EEPROM.read(20)); float g = 0; EEPROM.get(16, g); Serial.println(g);');
    expect(r.out).toEqual(['63', '248', '1.50', '63', '255', '1.50']);
  });
  it('ESP32 literals: 1.5 is a double (8 bytes), 1.5f is a float (4 bytes)', () => {
    const r = esp('EEPROM.begin(64); EEPROM.put(0, 1.5); Serial.println(EEPROM.read(7)); EEPROM.put(16, 1.5f); Serial.println(EEPROM.read(19)); Serial.println(EEPROM.read(20));');
    expect(r.out).toEqual(['63', '63', '255']);
  });
  it('AVR double is 4 bytes', () => {
    expect(uno('double d = 1.5; EEPROM.put(0, d); Serial.println(EEPROM.read(3)); Serial.println(EEPROM.read(4)); double e = 0; EEPROM.get(0, e); Serial.println(e);').out).toEqual(['63', '255', '1.50']);
  });
});

describe('EEPROM multi-declarator double', () => {
  it('double a = 1.5, b = 2.5: both are 8 bytes on ESP32 (the second declarator keeps the double flag)', () => {
    const r = esp('EEPROM.begin(64); double a = 1.5, b = 2.5; EEPROM.put(0, a); EEPROM.put(16, b); Serial.println(EEPROM.read(7)); Serial.println(EEPROM.read(23)); double c = 0; EEPROM.get(16, c); Serial.println(c); double d = 0; d = b; EEPROM.get(16, d); Serial.println(d);');
    expect(r.out).toEqual(['63', '64', '2.50', '2.50']);
  });
});
