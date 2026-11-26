// Unsigned 32-bit arithmetic wraps like C: unsigned long operands give an unsigned long result (AVR long is 32 bits, so this is
// the AVR "unsigned long" case; on 32-bit boards unsigned long is the plain unsigned int).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Unsigned check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('unsigned long arithmetic', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: subtraction, addition of a negative and multiplication wrap at 2^32`, () => {
      const r = run(board, 'unsigned long a = 5, b = 10; Serial.println(a - b); Serial.println(a + (-10)); unsigned long x = 100000UL; Serial.println(x * 100000UL); unsigned long d = a - b; Serial.println(d); Serial.println(100000UL * 100000UL);');
      expect(r.out).toEqual(['4294967291', '4294967291', '1410065408', '4294967291', '1410065408']);
      expect(r.notices).toEqual([]);
    });
    it(`${board}: millis() - prev for a prev "in the future" wraps (the rollover idiom)`, () => {
      const r = run(board, 'unsigned long prev = 4294967000UL; unsigned long d = millis() - prev; Serial.println(d >= 296 && d < 400); Serial.println((millis() - prev) >= 296);');
      expect(r.out).toEqual(['1', '1']);
    });
    it(`${board}: a signed long stays signed, mixed long and unsigned long is unsigned`, () => {
      const r = run(board, 'long a = 5, b = 10; Serial.println(a - b); long l = -1; unsigned long u = 1; Serial.println(l * u); Serial.println(l + 3);');
      expect(r.out).toEqual(['-5', '4294967295', '2']);
    });
  }
  it('arduino-uno: uint16_t arithmetic is unsigned int (16 bits); ESP32 promotes to int', () => {
    expect(run('arduino-uno', 'uint16_t a = 5, b = 10; Serial.println(a - b);').out).toEqual(['65531']);
    expect(run('esp32-s3', 'uint16_t a = 5, b = 10; Serial.println(a - b);').out).toEqual(['-5']);
  });
});

describe('unsigned follow-ups', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: mixed signed/unsigned comparison converts the signed side to unsigned`, () => {
      const r = run(board, 'unsigned long u = 5; long s = -1; Serial.println(u > s); Serial.println(s < u); Serial.println(u < s); Serial.println(s > u); unsigned int ui = 5; int si = -1; Serial.println(ui > si); Serial.println(si < ui); Serial.println(ui < si); Serial.println(si == 65535u); Serial.println(u == 5);');
      expect(r.out).toEqual(['0', '0', '1', '1', '0', '0', '1', board === 'arduino-uno' ? '1' : '0', '1']);
    });
    it(`${board}: >> on an unsigned value is logical`, () => {
      const r = run(board, 'Serial.println(3000000000UL >> 1); Serial.println(3000000000UL >> 31); Serial.println(0x80000000UL >> 4); unsigned long v = 3000000000UL; Serial.println(v >> 1); Serial.println(v << 1);');
      expect(r.out).toEqual(['1500000000', '1', '134217728', '1500000000', '1705032704']);
    });
    it(`${board}: unary minus on an unsigned value wraps`, () => {
      const r = run(board, 'unsigned long u = 1UL; Serial.println(-u); unsigned long w = 5; Serial.println(-w + 0); Serial.println(~u);');
      expect(r.out).toEqual(['4294967295', '4294967291', '4294967294']);
    });
    it(`${board}: U/UL suffix on hex literals is unsigned`, () => {
      const r = run(board, 'Serial.println(0xFFFFFFFFUL + 1); Serial.println(0xFFFFFFFFUL);');
      expect(r.out).toEqual(['0', '4294967295']);
    });
  }
  it('arduino-uno: signed long multiply wraps at 32 bits', () => {
    expect(run('arduino-uno', 'Serial.println(100000L * 300000L); long a = 100000; long b = 300000; Serial.println(a * b); Serial.println(2147483647L + 1);').out).toEqual(['-64771072', '-64771072', '-2147483648']);
  });
});
