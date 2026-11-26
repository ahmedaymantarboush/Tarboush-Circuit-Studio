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
