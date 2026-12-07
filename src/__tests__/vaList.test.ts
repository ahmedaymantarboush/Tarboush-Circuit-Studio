// User variadic functions: "...", va_list, va_start, va_arg, va_copy, va_end and vsnprintf/vsprintf.
// Semantics: C standard <stdarg.h>. Reading more arguments than were passed is undefined in C, so it is loud here.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, g: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Pgm check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `#include <stdarg.h>\n${g}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const U = 'arduino-uno';
const E = 'esp32-s3';
const LG = 'void lg(const char *fmt, ...) { char buf[64]; va_list ap; va_start(ap, fmt); vsnprintf(buf, sizeof(buf), fmt, ap); va_end(ap); Serial.println(buf); }';
const SUM = 'int sum(int n, ...) { va_list ap; va_start(ap, n); int s = 0; for (int i = 0; i < n; i++) s += va_arg(ap, int); va_end(ap); return s; }';

describe('variadic functions', () => {
  it('vsnprintf with %d and %s', () => {
    for (const b of [U, E]) expect(run(b, LG, 'lg("x=%d y=%s", 5, "hi");')).toEqual({ out: ['x=5 y=hi'], notices: [] });
  });
  it('va_arg(ap, int) sums', () => {
    for (const b of [U, E]) expect(run(b, SUM, 'Serial.println(sum(3, 10, 20, 30)); Serial.println(sum(0));')).toEqual({ out: ['60', '0'], notices: [] });
  });
  it('fixed parameters before the ellipsis keep their values', () => {
    const g = 'int pick(int a, int b, ...) { va_list ap; va_start(ap, b); int c = va_arg(ap, int); va_end(ap); return a * 100 + b * 10 + c; }';
    expect(run(U, g, 'Serial.println(pick(1, 2, 3));').out).toEqual(['123']);
  });
  it('va_arg of double formats with %f and prints as a float (ESP32)', () => {
    const g = 'double avg(int n, ...) { va_list ap; va_start(ap, n); double t = 0; for (int i = 0; i < n; i++) t += va_arg(ap, double); va_end(ap); return t / n; }';
    expect(run(E, g, 'Serial.println(avg(2, 2.0, 3.0));').out).toEqual(['2.50']);
    expect(run(E, LG, 'lg("%.2f|%d", 3.14159, 7);').out).toEqual(['3.14|7']);
  });
  it('va_arg of char* returns the string', () => {
    const g = 'void names(int n, ...) { va_list ap; va_start(ap, n); for (int i = 0; i < n; i++) { const char *s = va_arg(ap, const char *); Serial.println(s); } va_end(ap); }';
    expect(run(U, g, 'names(2, "ab", "cd");')).toEqual({ out: ['ab', 'cd'], notices: [] });
  });
  it('va_arg(ap, long) keeps 32 bits on AVR', () => {
    const g = 'long second(int n, ...) { va_list ap; va_start(ap, n); va_arg(ap, long); return va_arg(ap, long); }';
    expect(run(U, g, 'Serial.println(second(2, 1L, 70000L));').out).toEqual(['70000']);
  });
  it('va_copy reads independently', () => {
    const g = 'int two(int n, ...) { va_list a, b; va_start(a, n); va_copy(b, a); int x = va_arg(a, int); int y = va_arg(b, int); va_end(a); va_end(b); return x * 10 + y; }';
    expect(run(U, g, 'Serial.println(two(1, 4));').out).toEqual(['44']);
  });
  it('va_copy after one va_arg keeps the position', () => {
    const g = 'int mid(int n, ...) { va_list a, b; va_start(a, n); int x = va_arg(a, int); va_copy(b, a); int y = va_arg(b, int); int z = va_arg(a, int); va_end(a); va_end(b); return x * 100 + y * 10 + z; }';
    expect(run(U, g, 'Serial.println(mid(2, 1, 2));').out).toEqual(['122']);
  });
  it('a va_list can be handed to a helper', () => {
    const g = 'int take(va_list ap) { return va_arg(ap, int); } int first(int n, ...) { va_list ap; va_start(ap, n); int v = take(ap); va_end(ap); return v; }';
    expect(run(U, g, 'Serial.println(first(1, 42));').out).toEqual(['42']);
  });
  it('vsprintf into a big enough buffer', () => {
    const g = 'void f(const char *fmt, ...) { char b[16]; va_list ap; va_start(ap, fmt); vsprintf(b, fmt, ap); va_end(ap); Serial.println(b); }';
    expect(run(U, g, 'f("%d-%d", 1, 2);')).toEqual({ out: ['1-2'], notices: [] });
  });
  it('vsnprintf truncates to the buffer size', () => {
    const g = 'void f(const char *fmt, ...) { char b[6]; va_list ap; va_start(ap, fmt); vsnprintf(b, sizeof(b), fmt, ap); va_end(ap); Serial.println(b); }';
    expect(run(U, g, 'f("%s", "abcdefgh");').out).toEqual(['abcde']);
  });
});

describe('variadic argument conversions', () => {
  it('a char argument read as int is its number', () => {
    const g = 'void f(int n, ...) { va_list ap; va_start(ap, n); Serial.println(va_arg(ap, int)); va_end(ap); }';
    expect(run(U, g, "f(1, 'A');").out).toEqual(['65']);
  });
  it('va_arg(ap, double) printed directly keeps float formatting', () => {
    const g = 'void f(int n, ...) { va_list ap; va_start(ap, n); Serial.println(va_arg(ap, double)); va_end(ap); }';
    expect(run(E, g, 'f(1, 3.0);').out).toEqual(['3.00']);
  });
  it('vsnprintf formats only the arguments not yet read', () => {
    const g = 'void f(int n, const char *fmt, ...) { char b[16]; va_list ap; va_start(ap, fmt); int first = va_arg(ap, int); vsnprintf(b, sizeof(b), fmt, ap); Serial.println(first); Serial.println(b); va_end(ap); }';
    expect(run(U, g, 'f(0, "%d", 7, 8);').out).toEqual(['7', '8']);
  });
  it('vsnprintf into the middle of a buffer is refused loudly', () => {
    const g = 'void f(const char *fmt, ...) { char b[16]; va_list ap; va_start(ap, fmt); vsnprintf(b + 2, 8, fmt, ap); va_end(ap); }';
    expect(run(U, g, 'f("%d", 1);').notices.join('|')).toMatch(/vsnprintf\(\): the simulator did not model this fully/);
  });
});

describe('variadic misuse is loud', () => {
  it('reading more arguments than were passed', () => {
    const r = run(U, SUM, 'Serial.println(sum(3, 1, 2));');
    expect(r.out).toEqual(['3']);
    expect(r.notices.join('|')).toMatch(/va_arg\(\): the simulator did not model this fully/);
  });
  it('va_start outside a variadic function', () => {
    const r = run(U, '', 'va_list ap; va_start(ap, 1);');
    expect(r.notices.join('|')).toMatch(/va_start\(\): the simulator did not model this fully/);
  });
  it('vsnprintf without a va_list', () => {
    const r = run(U, '', 'char b[8]; vsnprintf(b, sizeof(b), "%d", 5);');
    expect(r.notices.join('|')).toMatch(/vsnprintf\(\): the simulator did not model this fully/);
  });
});
