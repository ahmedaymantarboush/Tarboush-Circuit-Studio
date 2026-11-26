// String() constructor, String concatenation, printf '*' width, unknown String methods.
// Sources (opened): ArduinoCore-avr cores/arduino/WString.cpp and arduino-esp32 cores/esp32/WString.cpp, stdlib_noniso.c (ultoa lowercase), avr-libc itoa docs.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string, globals = '') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'String check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const uno = (b: string) => run('arduino-uno', b);
const esp = (b: string) => run('esp32-s3', b);

describe('String() constructor', () => {
  it('int, negative int, string, char, float, char array', () => {
    expect(uno('Serial.println(String(5)); Serial.println(String(-3)); Serial.println(String("abc")); Serial.println(String(\'c\')); Serial.println(String(2.5)); char b[4] = "xyz"; Serial.println(String(b));').out)
      .toEqual(['5', '-3', 'abc', 'c', '2.50', 'xyz']);
  });
  it('a float variable keeps 2 decimals, an int variable none', () => {
    expect(uno('float f = 3.0; int i = 7; long l = 100000; Serial.println(String(f)); Serial.println(String(i)); Serial.println(String(l));').out).toEqual(['3.00', '7', '100000']);
  });
  it('decimal places argument for floats (dtostrf)', () => {
    expect(uno('Serial.println(String(3.14159, 3)); Serial.println(String(3.14159, 0)); Serial.println(String(2.0, 1));').out).toEqual(['3.142', ' 3', '2.0']);
  });
  it('base argument: lowercase digits (avr-libc itoa, esp32 ultoa), BIN, OCT', () => {
    expect(uno('Serial.println(String(255, HEX)); Serial.println(String(10, BIN)); Serial.println(String(8, OCT)); Serial.println(String(255, DEC));').out).toEqual(['ff', '1010', '10', '255']);
  });
  it('a negative int in HEX is unsigned on AVR (16 bit)', () => {
    expect(uno('Serial.println(String(-1, HEX));').out).toEqual(['ffff']);
  });
  it('String(analogRead(A0)) is a number, not 0', () => {
    expect(uno('Serial.println(String(analogRead(A0)).length());').out).toEqual(['1']);
    expect(uno('int v = 42; Serial.println(String(v) + "!");').out).toEqual(['42!']);
  });
  it('String(String) copies', () => {
    expect(uno('String s = "hi"; String r = String(s); Serial.println(r);').out).toEqual(['hi']);
  });
  it('same on ESP32', () => {
    expect(esp('Serial.println(String(5)); Serial.println(String(255, HEX)); Serial.println(String(1.5)); Serial.println(String("a") + "b");').out).toEqual(['5', 'ff', '1.50', 'ab']);
  });
});

describe('String of a negative in a non-decimal base on ESP32', () => {
  it('keeps the sign (arduino-esp32 ltoa); AVR gives the unsigned bits', () => {
    expect(esp('Serial.println(String(-255, HEX));').out).toEqual(['-ff']);
    expect(uno('Serial.println(String(-255, HEX));').out).toEqual(['ff01']);
  });
});

describe('String concatenation', () => {
  it('String(..) on either side of +, and +=', () => {
    expect(uno('String a = String("a") + "b"; Serial.println(a); Serial.println("x" + String(7)); String t = ""; t += String(1); t += String(22); Serial.println(t); Serial.println(String(5) + String(6)); Serial.println((String(5) + String(6)).length());').out)
      .toEqual(['ab', 'x7', '122', '56', '2']);
  });
  it('appending a float adds 2 decimals like String::concat(double)', () => {
    expect(uno('String u = "n="; u += 5; u += 2.5; u += \'c\'; Serial.println(u); float f = 1.0; String v = "f=" + String(f); Serial.println(v); String w = "a"; w.concat(1.5); Serial.println(w); float g = 2.0; String x = "v="; x += g; Serial.println(x); Serial.println(String("w=") + g);').out).toEqual(['n=52.50c', 'f=1.00', 'a1.50', 'v=2.00', 'w=2.00']);
  });
});

describe('printf star width', () => {
  it('%*d, %-*d, %.*f, negative width', () => {
    expect(uno('Serial.printf("[%*d]\\n", 5, 42); Serial.printf("[%-*d]\\n", 5, 42); Serial.printf("[%.*f]\\n", 2, 3.14159); Serial.printf("[%*d]\\n", -4, 7); Serial.printf("[%0*d]\\n", 5, 42);').out)
      .toEqual(['[   42]', '[42   ]', '[3.14]', '[7   ]', '[00042]']);
  });
});

describe('unknown String method', () => {
  it('gives a loud notice', () => {
    const r = uno('String q = "hi"; q.foo(); Serial.println(q);');
    expect(r.out).toEqual(['hi']);
    expect(r.notices.some((n) => /String\.foo\(\) is not implemented/.test(n))).toBe(true);
  });
  it('compareTo, setCharAt, reserve work', () => {
    expect(uno('String a = "abc"; Serial.println(a.compareTo("abd")); Serial.println(a.compareTo("abc")); a.setCharAt(1, \'X\'); Serial.println(a); a.reserve(20); Serial.println(a.length());').out).toEqual(['-1', '0', 'aXc', '3']);
  });
});
