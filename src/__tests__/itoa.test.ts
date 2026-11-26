// itoa/ltoa/utoa/ultoa/dtostrf into a char buffer. Sources opened: avr-libc stdlib docs (itoa sign only in base 10, lowercase),
// newlib itoa.c (espressif/newlib-esp32: base 10 signed, other bases unsigned), arduino-esp32 stdlib_noniso.c (ltoa signs in any base 2..16).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Itoa check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); char b[40]; ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const P = (s: string) => `Serial.println(${s}); `;

describe('itoa family', () => {
  it('itoa base 10 and lowercase hex, both cores', () => {
    for (const b of ['arduino-uno', 'esp32-s3']) {
      const r = run(b, `itoa(1234, b, 10); ${P('b')} itoa(255, b, 16); ${P('b')} itoa(-42, b, 10); ${P('b')} itoa(5, b, 2); ${P('b')} itoa(0, b, 10); ${P('b')}`);
      expect(r.out).toEqual(['1234', 'ff', '-42', '101', '0']);
      expect(r.notices).toEqual([]);
    }
  });
  it('itoa of a negative int in a non-decimal base is unsigned (16-bit AVR, 32-bit ESP32)', () => {
    expect(run('arduino-uno', `itoa(-255, b, 16); ${P('b')}`).out).toEqual(['ff01']);
    expect(run('esp32-s3', `itoa(-255, b, 16); ${P('b')}`).out).toEqual(['ffffff01']);
  });
  it('ltoa/ultoa/utoa', () => {
    expect(run('arduino-uno', `ltoa(-70000L, b, 10); ${P('b')} ultoa(70000UL, b, 16); ${P('b')} utoa(65535, b, 10); ${P('b')}`).out).toEqual(['-70000', '11170', '65535']);
    expect(run('esp32-s3', `ltoa(-255L, b, 16); ${P('b')}`).out).toEqual(['-ff']); // arduino-esp32 ltoa signs in any base
  });
  it('base limits: itoa 2..36, arduino-esp32 ltoa/ultoa 2..16 (empty string outside), avr-libc ltoa up to 36', () => {
    expect(run('esp32-s3', `itoa(35, b, 36); ${P('b')} ltoa(35L, b, 20); ${P('b')} ultoa(35UL, b, 16); ${P('b')} itoa(5, b, 1); ${P('b')}`).out).toEqual(['z', '23']);
    expect(run('arduino-uno', `ltoa(35L, b, 36); ${P('b')}`).out).toEqual(['z']);
  });
  it('the return value is the buffer', () => {
    expect(run('arduino-uno', `Serial.println(itoa(77, b, 10));`).out).toEqual(['77']);
  });
  it('a buffer that is too small fails loudly and writes nothing', () => {
    const r = run('arduino-uno', `char s[3]; s[0] = 'x'; itoa(12345, s, 10); Serial.println(s[0]);`);
    expect(r.notices.some((x) => /itoa\(\) could not run/.test(x))).toBe(true);
    expect(r.out).toEqual(['x']);
  });
  it('dtostrf: fixed notation, width pads left, negative width pads right', () => {
    expect(run('arduino-uno', `dtostrf(3.14159, 8, 2, b); Serial.print("["); Serial.print(b); Serial.println("]"); dtostrf(2.5, -6, 1, b); Serial.print("["); Serial.print(b); Serial.println("]"); dtostrf(-1.5, 1, 3, b); Serial.println(b);`).out).toEqual(['[    3.14]', '[2.5   ]', '-1.500']);
  });
});

// arduino-esp32 cores/esp32/stdlib_noniso.c (master, opened): dtostrf has no left-justify for a negative width, nan and inf are bare
// "nan"/"inf", the value is rounded by adding 0.5 ulp-of-precision and digits are cut one at a time; ltoa/ultoa with a bad base write "" and return the buffer.
describe('ESP32 dtostrf and ltoa from stdlib_noniso.c', () => {
  const br = (s: string) => `Serial.print("["); Serial.print(${s}); Serial.println("]"); `;
  it('width pads on the left, a negative width does not left-justify (it pads nothing)', () => {
    const r = run('esp32-s3', `dtostrf(3.14159, 8, 2, b); ${br('b')} dtostrf(2.5, -6, 1, b); ${br('b')} dtostrf(-2.5, 6, 1, b); ${br('b')} dtostrf(7, 0, 0, b); ${br('b')} dtostrf(0, 5, 0, b); ${br('b')}`);
    expect(r.out).toEqual(['[    3.14]', '[2.5]', '[  -2.5]', '[7]', '[    0]']);
    expect(r.notices).toEqual([]);
  });
  it('nan and inf are bare, with no padding and no sign', () => {
    const r = run('esp32-s3', `dtostrf(NAN, 8, 2, b); ${br('b')} dtostrf(INFINITY, 8, 2, b); ${br('b')} dtostrf(-INFINITY, 8, 2, b); ${br('b')}`);
    expect(r.out).toEqual(['[nan]', '[inf]', '[inf]']);
  });
  it('rounding follows the library algorithm (1.999 and 9.999 carry, a negative that rounds to zero keeps its sign)', () => {
    const r = run('esp32-s3', `dtostrf(1.999, 1, 2, b); ${br('b')} dtostrf(9.999, 1, 2, b); ${br('b')} dtostrf(-0.001, 1, 2, b); ${br('b')} dtostrf(0.125, 1, 2, b); ${br('b')} dtostrf(123.456, 10, 1, b); ${br('b')}`);
    expect(r.out).toEqual(['[2.00]', '[10.00]', '[-0.00]', '[0.13]', '[     123.5]']);
  });
  it('the digit-cutting algorithm differs from printf rounding on some values (0.285 gives 0.29, 123456789.125 gives .12, 1e21 prints all its digits)', () => {
    const r = run('esp32-s3', `dtostrf(0.285, 1, 2, b); ${br('b')} dtostrf(123456789.125, 1, 2, b); ${br('b')}`);
    expect(r.out).toEqual(['[0.29]', '[123456789.12]']);
    expect(run('arduino-uno', `dtostrf(0.285, 1, 2, b); ${br('b')}`).out).toEqual(['[0.28]']);
  });
  it('a negative precision is refused loudly (the library takes an unsigned int and would run for billions of digits)', () => {
    const r = run('esp32-s3', `b[0] = 'x'; b[1] = 0; dtostrf(1.5, 1, -1, b); ${br('b')}`);
    expect(r.out).toEqual(['[x]']);
    expect(r.notices.filter((x) => /dtostrf/.test(x)).length).toBe(1);
  });
  it('a precision above 40 is refused loudly, 40 still works', () => {
    const r = run('esp32-s3', `char c[80]; c[0] = 'x'; c[1] = 0; dtostrf(1.5, 1, 41, c); Serial.print("["); Serial.print(c); Serial.println("]");`);
    expect(r.out).toEqual(['[x]']);
    expect(r.notices.filter((x) => /dtostrf/.test(x)).length).toBe(1);
    const ok = run('esp32-s3', `char c[60]; dtostrf(1.5, 1, 40, c); Serial.println(strlen(c));`);
    expect(ok.out).toEqual(['42']);
    expect(ok.notices).toEqual([]);
  });
  it('ltoa and ultoa with a bad base write an empty string and return the buffer, not NULL', () => {
    const r = run('esp32-s3', `b[0] = 'x'; b[1] = 0; char* p = ltoa(5, b, 17); ${br('b')} Serial.println(p ? "buf" : "null"); b[0] = 'y'; b[1] = 0; char* q = ultoa(5, b, 1); ${br('b')} Serial.println(q ? "buf" : "null"); ltoa(255, b, 16); ${br('b')} ltoa(-255, b, 16); ${br('b')}`);
    expect(r.out).toEqual(['[]', 'buf', '[]', 'buf', '[ff]', '[-ff]']);
  });
});

