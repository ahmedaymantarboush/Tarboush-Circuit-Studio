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
const uno = (b: string, g = '') => run('arduino-uno', b, g);
const esp = (b: string) => run('esp32-s3', b);
const pico = (k: string, b: string) => run(k, b);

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

describe('float += is arithmetic, not text (QA regression)', () => {
  it('float += float, double +=, int += float, += sqrt, += array element, += literal', () => {
    expect(uno('float r = 1.0; r += 1.5; Serial.println(r); double d = 0; d += 0.1; d += 0.1; Serial.println(d); int n = 3; n += 2.5; Serial.println(n); float q = 0; q += sqrt(4.0); Serial.println(q); float a[3] = {1.5, 2.5, 3.0}; float s = 0; for (int i = 0; i < 3; i++) s += a[i]; Serial.println(s); Serial.println(s / 4);').out)
      .toEqual(['2.50', '0.20', '5', '2.00', '7.00', '1.75']);
  });
  it('int array sum, float struct member +=', () => {
    expect(uno('int a[3] = {1, 2, 3}; int s = 0; for (int i = 0; i < 3; i++) s += a[i]; Serial.println(s);').out).toEqual(['6']);
    expect(uno('Serial.println(t.x);', 'struct P { float x; int n; }; P t = {1.5, 2};').out.length).toBe(1);
  });
  it('String += float still appends text with 2 decimals', () => {
    expect(uno('float f = 2.0; String s = "v="; s += f; s += 1.5; Serial.println(s);').out).toEqual(['v=2.001.50']);
  });
});

describe('isFloatExpr: integer-valued results of float functions print with 2 decimals', () => {
  it('floor, ceil, trunc, fmod, max/min of floats, String.toFloat, struct float member', () => {
    expect(uno('Serial.println(floor(2.7)); Serial.println(ceil(2.1)); Serial.println(trunc(2.9)); Serial.println(fmod(7.0, 2.0)); float a = 1.0, b = 3.0; Serial.println(max(a, b)); Serial.println(min(a, b)); String s = "4"; Serial.println(s.toFloat()); Serial.println(String(floor(2.7)));').out)
      .toEqual(['2.00', '3.00', '2.00', '1.00', '3.00', '1.00', '4.00', '2.00']);
  });
  it('struct float member prints 2 decimals, int member none; round() stays an integer (Arduino macro)', () => {
    expect(uno('Serial.println(t.x); Serial.println(t.n); Serial.println(round(2.5)); Serial.println(max(2, 3));', 'struct P { float x; int n; }; P t = {2.0, 2};').out).toEqual(['2.00', '2', '3', '3']);
  });
});

describe('uninitialised String, abs, struct member +=, round per core', () => {
  it('String q; is empty, so q += float appends text and length works', () => {
    expect(uno('float f = 2.0; String q; q += f; Serial.println(q); Serial.println(q.length()); String r; r += 5; Serial.println(r); Serial.println(gs.length()); gs += 1.5; Serial.println(gs);', 'String gs;').out)
      .toEqual(['2.00', '4', '5', '0', '1.50']);
  });
  it('String a, b; both declarators start empty', () => {
    expect(uno('String a, b; a += 1.5; b += 2; Serial.println(a); Serial.println(b); Serial.println(b.length());').out).toEqual(['1.50', '2', '1']);
  });
  it('abs keeps the argument type: float stays float, int stays int', () => {
    expect(uno('float g = -3.0; Serial.println(abs(g)); Serial.println(abs(-2.0)); Serial.println(abs(-3)); int k = -4; Serial.println(abs(k));').out).toEqual(['3.00', '2.00', '3', '4']);
  });
  it('struct member +=: float member stays arithmetic and prints 2 decimals, int member plain', () => {
    expect(uno('t.x += 1.5; t.x += 1.0; t.n += 2; t.n += 1; Serial.println(t.x); Serial.println(t.n);', 'struct P { float x; int n; }; P t = {1.0, 1};').out).toEqual(['3.50', '4']);
  });
  it('round: AVR macro returns a long (3), arduino-esp32 uses std::round (a double: 3.00)', () => {
    expect(uno('Serial.println(round(2.5)); Serial.println(round(-2.5));').out).toEqual(['3', '-3']);
    expect(esp('Serial.println(round(2.5)); Serial.println(round(-2.5)); long r = round(2.5); Serial.println(r);').out).toEqual(['3.00', '-3.00', '3']);
  });
  it.each(['rp2040-pico', 'rp2040-pico-w', 'rp2350-pico2', 'xiao-rp2040', 'badger-2350'])('round on %s is arduino-pico std::round (a double)', (k) => {
    expect(pico(k, 'Serial.println(round(2.5)); long r = round(2.5); Serial.println(r);').out).toEqual(['3.00', '3']);
  });
  it('SPISettings(...) on Pico and ESP32 gives no notice', () => {
    for (const k of ['rp2040-pico', 'esp32-s3']) expect(pico(k, 'SPI.begin(); SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0)); SPI.endTransaction();').notices).toEqual([]);
  });
});
