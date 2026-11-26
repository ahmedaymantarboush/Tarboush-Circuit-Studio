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

describe('unsigned follow-ups 2', () => {
  it('arduino-uno: unsigned int compared with long compares as signed long (long is wider)', () => {
    const r = run('arduino-uno', 'unsigned int ui = 65535; long l = -1; Serial.println(ui > l); Serial.println(l < ui); unsigned int u2 = 5; Serial.println(u2 < l);');
    expect(r.out).toEqual(['1', '1', '0']);
  });
  it('arduino-uno: 0xFFFF is an unsigned int on AVR, so 0xFFFF + 1 wraps to 0; 0x7FFF + 1 is a signed int overflow', () => {
    expect(run('arduino-uno', 'Serial.println(0xFFFF + 1); Serial.println(0xFFFF); Serial.println(0x10000 + 1);').out).toEqual(['0', '65535', '65537']);
  });
  it('esp32-s3: 0xFFFF + 1 is 65536 (int is 32 bits)', () => {
    expect(run('esp32-s3', 'Serial.println(0xFFFF + 1);').out).toEqual(['65536']);
  });
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: compound >>= and <<= parse and run (CRC loop)`, () => {
      const r = run(board, 'unsigned int c = 0xA001; c >>= 1; Serial.println(c); c <<= 2; Serial.println(c); byte b = 0x81; for (int i = 0; i < 8; i++) { if (b & 1) b = (b >> 1) ^ 0x8C; else b >>= 1; } Serial.println(b); unsigned long v = 3000000000UL; v >>= 1; Serial.println(v); int arr[2] = {16, 3}; arr[0] >>= 2; arr[1] <<= 3; Serial.println(arr[0]); Serial.println(arr[1]);');
      expect(r.out).toEqual(['20480', board === 'arduino-uno' ? '16384' : '81920', '210', '1500000000', '4', '24']);
      expect(r.notices).toEqual([]);
    });
  }
});

describe('casts to unsigned', () => {
  it('arduino-uno: (unsigned int)s >> 1 is logical on the 16-bit value; (unsigned)/(int) casts wrap at 16 bits', () => {
    const r = run('arduino-uno', 'int s = -1; Serial.println((unsigned int)s >> 1); Serial.println((unsigned)s); Serial.println((unsigned long)s); Serial.println((int)70000L); Serial.println((unsigned int)70000L); Serial.println((unsigned long)s >> 28);');
    expect(r.out).toEqual(['32767', '65535', '4294967295', '4464', '4464', '15']);
  });
  it('esp32-s3: (unsigned int)s >> 1 is logical on the 32-bit value', () => {
    const r = run('esp32-s3', 'int s = -1; Serial.println((unsigned int)s >> 1); Serial.println((unsigned)s); Serial.println((uint8_t)s >> 1); Serial.println((int)70000L);');
    expect(r.out).toEqual(['2147483647', '4294967295', '127', '70000']);
  });
});

describe('sprintf / snprintf', () => {
  it('esp32-s3: formats ints, floats, strings, chars, hex and padding into a buffer', () => {
    const r = run('esp32-s3', 'char b[64]; int n = sprintf(b, "%d|%5d|%-5d|%05d|%x|%X|%c|%s|%.2f|%8.3f|%u|%ld", 42, 42, 42, 42, 255, 255, \'A\', "hi", 3.14159, 2.5, -1, 123456L); Serial.println(b); Serial.println(n); char t[8]; int m = snprintf(t, sizeof(t), "value=%d", 123456); Serial.println(t); Serial.println(m);');
    expect(r.out).toEqual(['42|   42|42   |00042|ff|FF|A|hi|3.14|   2.500|4294967295|123456', '63', 'value=1', '12']);
    expect(r.notices).toEqual([]);
  });
  it('arduino-uno: %d is 16 bits, %ld is 32 bits, %u wraps to 16 bits, and %f prints ? (avr-libc default vfprintf)', () => {
    const r = run('arduino-uno', 'char b[48]; sprintf(b, "%d|%ld|%u|%x|%f|%5.1f|", 70000L, 70000L, -1, -1, 1.5, 2.5); Serial.println(b); char c[16]; snprintf(c, sizeof(c), "%s-%d", "ab", 7); Serial.println(c);');
    expect(r.out).toEqual(['4464|70000|65535|ffff|?|    ?|', 'ab-7']);
  });
  it('a char array argument works for %s, and an overflowing sprintf is loud and writes nothing', () => {
    const r = run('esp32-s3', 'char name[8] = "bob"; char b[10]; sprintf(b, "hi %s", name); Serial.println(b); char s[4] = "xyz"; sprintf(s, "%d", 123456); Serial.println(s);');
    expect(r.out).toEqual(['hi bob', 'xyz']);
    expect(r.notices.some((x) => x.includes('sprintf'))).toBe(true);
  });
});

describe('sprintf details', () => {
  it('%ld wraps to signed 32 bits, %lu does not, and the result is NUL terminated over old contents', () => {
    const r = run('arduino-uno', 'char b[32] = "abcdefgh"; sprintf(b, "%ld|%lu", 3000000000UL, 3000000000UL); Serial.println(b); sprintf(b, "x"); Serial.println(b); Serial.println(strlen(b));');
    expect(r.out).toEqual(['-1294967296|3000000000', 'x', '1']);
  });
});

describe('arrays with a partial initializer keep their declared size', () => {
  it('arduino-uno: int h[5] = {1,2} has 5 elements (sizeof 10), the rest zero and writable; long and float too', () => {
    const r = run('arduino-uno', 'int h[5] = {1, 2}; Serial.println(sizeof(h)); Serial.println(sizeof(h) / sizeof(h[0])); Serial.println(h[4]); h[4] = 9; Serial.println(h[4]); long l[4] = {7}; Serial.println(sizeof(l)); Serial.println(l[3]); float f[3] = {1.5}; Serial.println(sizeof(f)); Serial.println(f[2]); char c[6] = {\'a\', \'b\'}; Serial.println(sizeof(c)); Serial.println(strlen(c)); int full[3] = {1, 2, 3}; Serial.println(sizeof(full));');
    expect(r.out).toEqual(['10', '5', '0', '9', '16', '0', '12', '0.00', '6', '2', '6']);
    expect(r.notices).toEqual([]);
  });
  it('esp32-s3: int h[5] = {1,2} is 20 bytes and the tail is zero', () => {
    const r = run('esp32-s3', 'int h[5] = {1, 2}; int sum = 0; for (unsigned i = 0; i < sizeof(h) / sizeof(h[0]); i++) sum += h[i]; Serial.println(sizeof(h)); Serial.println(sum);');
    expect(r.out).toEqual(['20', '3']);
  });
});

function runG(board: string, globals: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Fn check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('default arguments and overloads', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: default arguments, including one given only on the prototype`, () => {
      const r = runG(board, 'int add(int a, int b = 10) { return a + b; }\nint mul(int a, int b = 2, int c = 3);\nint mul(int a, int b, int c) { return a * b * c; }\nvoid blink(int pin, int ms = 100, bool inv = false) { Serial.println(pin * 1000 + ms + (inv ? 1 : 0)); }', 'Serial.println(add(1)); Serial.println(add(1, 2)); Serial.println(mul(2)); Serial.println(mul(2, 5)); Serial.println(mul(2, 5, 7)); blink(3); blink(3, 50); blink(3, 50, true);');
      expect(r.out).toEqual(['11', '3', '12', '30', '70', '3100', '3050', '3051']);
      expect(r.notices).toEqual([]);
    });
    it(`${board}: overloads chosen by argument count and type`, () => {
      const r = runG(board, 'void show(int v) { Serial.println(v + 1000); }\nvoid show(float v) { Serial.println(v * 2); }\nvoid show(const char* s) { Serial.println(s); }\nvoid show(int a, int b) { Serial.println(a + b); }\nint twice(int x) { return x * 2; }\nlong twice(long x, long y) { return x * y; }', 'show(5); show(1.5); show("hi"); show(3, 4); Serial.println(twice(4)); Serial.println(twice(4L, 5L));');
      expect(r.out).toEqual(['1005', '3.00', 'hi', '7', '8', '20']);
      expect(r.notices).toEqual([]);
    });
  }
});

describe('overload return types and default preference', () => {
  it('the call picks the matching return type (float vs int) and the overload needing fewer defaults', () => {
    const r = runG('esp32-s3', 'float sq(float x) { return x * x; }\nint sq(int x) { return x * x; }\nint f(int a) { return 1; }\nint f(int a, int b = 5) { return 2; }', 'Serial.println(sq(3)); Serial.println(sq(1.5)); Serial.println(f(1)); Serial.println(f(1, 2));');
    expect(r.out).toEqual(['9', '2.25', '1', '2']);
  });
});

describe('compound shift evaluates its target once', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: a[i++] >>= 1 and a[i++] <<= 1 touch one element and advance i once`, () => {
      const r = runG(board, 'int a[3] = {8, 16, 32};\nint calls = 0;\nint idx() { calls++; return 1; }', 'int i = 0; a[i++] >>= 1; Serial.println(a[0]); Serial.println(i); a[i++] <<= 2; Serial.println(a[1]); Serial.println(i); a[idx()] >>= 1; Serial.println(a[1]); Serial.println(calls);');
      expect(r.out).toEqual(['4', '1', '64', '2', '32', '1']);
    });
  }
});

describe('writes through a dereferenced pointer', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: *o = v, *o += v, (*o)++, ++*o, --*o, *o <<= 1 through &x reach the variable`, () => {
      const r = runG(board, 'void set(int* o) { *o = 5; }\nvoid bump(int* o) { *o += 2; (*o)++; ++*o; }\nvoid sh(int* o) { *o <<= 1; --*o; }\nvoid setf(float* f) { *f = 2.5; *f *= 2; }\nvoid setc(char* c) { *c = \'b\'; }', 'int x = 1; set(&x); Serial.println(x); bump(&x); Serial.println(x); sh(&x); Serial.println(x); float f = 0; setf(&f); Serial.println(f); char c = \'a\'; setc(&c); Serial.println(c); int y = 3; int* q = &y; *q = 10; (*q)--; Serial.println(y); Serial.println(*q);');
      expect(r.out).toEqual(['5', '9', '17', '5.00', 'b', '9', '9']);
      expect(r.notices).toEqual([]);
    });
    it(`${board}: a pointer that points at an array writes element 0, and *p reads it`, () => {
      const r = runG(board, '', 'int a[2] = {8, 16}; int* p = a; *p += 1; (*p)++; ++*p; Serial.println(a[0]); Serial.println(*p); *p = *p * 2; Serial.println(a[0]); Serial.println(a[1]); int b[2][2] = {{1, 2}, {3, 4}}; Serial.println(*b[1]);');
      expect(r.out).toEqual(['11', '11', '22', '16', '3']);
      expect(r.notices).toEqual([]);
    });
  }
  it('a read or write through a pointer outside its array is loud, not dropped', () => {
    const r = runG('esp32-s3', '', 'int a[2] = {8, 16}; int* p = a; *(p + 5) = 3; Serial.println(a[1]); Serial.println(*(p + 5));');
    expect(r.out[0]).toBe('16');
    expect(r.notices.filter((x) => /through a pointer/.test(x)).length).toBe(2);
  });
});

describe('pointer arithmetic over arrays', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: p++, &a[i], p - a, *(p + n), p[i], p += n alias the array`, () => {
      const r = runG(board, '', 'int a[4] = {10, 20, 30, 40}; int* p = a; p++; *p = 9; Serial.println(a[1]); p = &a[2]; *p = 7; Serial.println(a[2]); Serial.println(p - a); Serial.println(*(p + 1)); *(p + 1) -= 3; Serial.println(a[3]); Serial.println(p[1]); Serial.println(p[-1]); p[0] = 5; Serial.println(a[2]); p += 1; Serial.println(*p); p -= 3; Serial.println(*p); p--; p++; Serial.println(*p);');
      expect(r.out).toEqual(['9', '7', '2', '40', '37', '37', '9', '5', '37', '10', '10']);
      expect(r.notices).toEqual([]);
    });
    it(`${board}: walking a pointer over an array, end-pointer loops and pointer comparison`, () => {
      const r = runG(board, '', 'int a[4] = {1, 2, 3, 4}; int* p = a; for (int i = 0; i < 4; i++) { *p = *p * 2; p++; } Serial.println(a[0]); Serial.println(a[3]); Serial.println(p == a + 4); Serial.println(p > a); Serial.println(p - a); int sum = 0; for (int* q = a; q < a + 4; q++) sum += *q; Serial.println(sum); int* e = &a[3]; Serial.println(e == p - 1); Serial.println(e != a);');
      expect(r.out).toEqual(['2', '8', '1', '1', '4', '20', '1', '1']);
    });
    it(`${board}: an offset pointer passed to a user function, float pointees, and char pointers into text`, () => {
      const r = runG(board, 'int sum(int* q, int n) { int s = 0; for (int i = 0; i < n; i++) s += q[i]; return s; }\nvoid zero(int* q) { *q = 0; q[1] = 0; }', 'int a[4] = {1, 2, 3, 4}; Serial.println(sum(a + 1, 2)); zero(a + 2); Serial.println(a[2]); Serial.println(a[3]); Serial.println(a[1]); float f[3] = {1.5, 2.5, 3.5}; float* fp = f + 1; Serial.println(*fp); *fp += 1; Serial.println(f[1]); char s[] = "hello"; char* c = s + 1; Serial.println(c); Serial.println(*c);');
      expect(r.out).toEqual(['5', '0', '0', '2', '2.50', '3.50', 'ello', 'e']);
      expect(r.notices).toEqual([]);
    });
  }
  it('an offset pointer handed to a writing library call is loud, not silently written to the wrong place', () => {
    const r = runG('esp32-s3', '', 'int a[4] = {1, 2, 3, 4}; memset(a + 1, 0, 8); Serial.println(a[1]);');
    expect(r.notices.some((x) => /memset/.test(x))).toBe(true);
    expect(r.out).toEqual(['2']);
  });
});

describe('pointer arithmetic details', () => {
  it('++p / --p move the pointer, and a float pointee prints as a float', () => {
    const r = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a; ++p; Serial.println(*p); ++p; Serial.println(*p); --p; Serial.println(*p); float f[2] = {1, 3}; float* fp = f + 1; Serial.println(*fp); Serial.println(fp[0]); Serial.println(*(f + 1));');
    expect(r.out).toEqual(['2', '3', '2', '3.00', '3.00', '3.00']);
  });
});

describe('array sizes given by a constant expression', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: const N, N * 2 and 2 + 3 sizes with a partial initializer keep the declared size`, () => {
      const r = runG(board, 'const int N = 5;\nint g[N] = {1, 2};', 'int h[N] = {1, 2}; int k[2 + 3] = {1}; int m[N * 2] = {7}; Serial.println(sizeof(h) / sizeof(h[0])); Serial.println(sizeof(k) / sizeof(k[0])); Serial.println(sizeof(m) / sizeof(m[0])); Serial.println(sizeof(g) / sizeof(g[0])); int sum = 0; for (unsigned i = 0; i < sizeof(h) / sizeof(h[0]); i++) sum += h[i] + 1; Serial.println(sum); Serial.println(h[4]); Serial.println(m[9]);');
      expect(r.out).toEqual(['5', '5', '10', '5', '8', '0', '0']);
      expect(r.notices).toEqual([]);
    });
  }
});

describe('C strings used as pointers', () => {
  const fns = 'int slen(const char* s) { int n = 0; while (*s++) n++; return n; }\nint cnt(const char* s, char c) { int n = 0; for (; *s; s++) if (*s == c) n++; return n; }\nconst char* skip(const char* s) { while (*s == \' \') s++; return s; }\nconst char* GMSG = "global text";';
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: walking a const char* with s++ and *s`, () => {
      const r = runG(board, fns, 'const char* s = "hello"; int n = 0; while (*s) { n++; s++; } Serial.println(n); const char* t = "hey"; for (const char* p = t; *p; p++) Serial.print(*p); Serial.println(); const char* g = GMSG; g += 7; Serial.println(g); Serial.println(*g);');
      expect(r.out).toEqual(['5', 'hey', 'text', 't']);
      expect(r.notices).toEqual([]);
    });
    it(`${board}: s + n, *(s + n), p - s and printing an advanced pointer`, () => {
      const r = runG(board, fns, 'const char* s = "hello"; Serial.println(s + 1); Serial.println(*(s + 1)); const char* p = s + 2; Serial.println(p - s); p++; Serial.println(p); Serial.println(p == s + 3); Serial.println(p > s); Serial.println(strlen(s + 2)); Serial.println("world" + 2);');
      expect(r.out).toEqual(['ello', 'e', '2', 'lo', '1', '1', '3', 'rld']);
    });
    it(`${board}: C string parameters walked inside functions`, () => {
      const r = runG(board, fns, 'Serial.println(slen("hello")); Serial.println(cnt("banana", \'a\')); Serial.println(skip("   hi")); const char* m = "  yo"; Serial.println(skip(m));');
      expect(r.out).toEqual(['5', '3', 'hi', 'yo']);
    });
    it(`${board}: String::c_str() as a pointer`, () => {
      const r = runG(board, '', 'String S = "abc"; const char* p = S.c_str(); p++; Serial.println(*p); Serial.println(p); Serial.println(S + 1); String T = "x"; T += 1; Serial.println(T);');
      expect(r.out).toEqual(['b', 'bc', 'abc1', 'x1']);
    });
  }
});

describe('C string pointer forms', () => {
  it('parameter arithmetic, ++s, n + s, (s + 1) + 1 and c_str() + n', () => {
    const r = runG('esp32-s3', 'const char* tail(const char* s) { return s + 2; }\nconst char* adv(const char* s) { s += 1; return s; }\nconst char* pre(const char* s) { ++s; return s; }', 'const char* s = "hello"; Serial.println(tail(s)); Serial.println(adv(s)); Serial.println(pre(s)); Serial.println(1 + s); Serial.println((s + 1) + 1); String S = "abcd"; Serial.println(S.c_str() + 2);');
    expect(r.out).toEqual(['llo', 'ello', 'ello', 'ello', 'llo', 'cd']);
  });
});

describe('pointer sign and bounds', () => {
  it('p + n and p - n go the right way, n + p too', () => {
    const r = runG('esp32-s3', '', 'int a[4] = {10, 20, 30, 40}; int* p = a + 1; Serial.println(*(p + 1)); Serial.println(*(p - 1)); Serial.println(*(2 + p)); int* q = p + 2; Serial.println(*q); q = q - 1; Serial.println(*q); q += 1; q -= 2; Serial.println(*q);');
    expect(r.out).toEqual(['30', '10', '40', '40', '30', '20']);
    expect(r.notices).toEqual([]);
  });
  it('the last element is readable and writable, one past it and one before the start are loud', () => {
    const ok = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a; Serial.println(*(p + 2)); *(p + 2) = 9; Serial.println(a[2]); Serial.println(p[2]); p[2] = 8; Serial.println(a[2]); int* q = a + 1; Serial.println(q[-1]); *(q - 1) = 5; Serial.println(a[0]);');
    expect(ok.out).toEqual(['3', '9', '9', '8', '1', '5']);
    expect(ok.notices).toEqual([]);
    const readEnd = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a; Serial.println(*(p + 3));');
    expect(readEnd.notices.filter((x) => /through a pointer/.test(x)).length).toBe(1);
    const writeEnd = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a; *(p + 3) = 7; Serial.println(a[2]);');
    expect(writeEnd.out).toEqual(['3']);
    expect(writeEnd.notices.filter((x) => /through a pointer/.test(x)).length).toBe(1);
    const idxEnd = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a + 1; Serial.println(p[2]);');
    expect(idxEnd.notices.filter((x) => /through a pointer/.test(x)).length).toBe(1);
    const idxOk = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a + 1; Serial.println(p[1]);');
    expect(idxOk.out).toEqual(['3']);
    const before = runG('esp32-s3', '', 'int a[3] = {1, 2, 3}; int* p = a; Serial.println(p[-1]); Serial.println(*(p - 1));');
    expect(before.notices.filter((x) => /through a pointer/.test(x)).length).toBe(1); // one notice per kind, both are reads
  });
});

describe('pointer casts that reinterpret the element width, and index out of range', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: *(uint32_t*)buf over a uint8_t array is refused loudly, same-width casts are fine`, () => {
      const r = runG(board, '', 'uint8_t buf[4] = {1, 2, 3, 4}; uint32_t w = *(uint32_t*)buf; Serial.println(w); const char* c = (const char*)buf; Serial.println((int)*(uint8_t*)buf); int8_t* q = (int8_t*)buf; Serial.println(q[1]);');
      expect(r.notices.filter((x) => /pointer cast/.test(x)).length).toBe(1);
      expect(r.out.slice(1)).toEqual(['1', '2']);
    });
    it(`${board}: reading a plain array outside its bounds is loud`, () => {
      const r = runG(board, '', 'int a[3] = {1, 2, 3}; int* p = a; Serial.println(p[-1]); Serial.println(a[3]); Serial.println(a[2]); Serial.println(a[0]);');
      expect(r.notices.filter((x) => /array index/.test(x)).length).toBe(1);
      expect(r.out.slice(-2)).toEqual(['3', '1']);
    });
  }
});

describe('array index bounds, one case per run', () => {
  const idxNotices = (body: string) => runG('esp32-s3', '', `int a[3] = {1, 2, 3}; int* p = a; ${body}`).notices.filter((x) => /array index/.test(x)).length;
  it('-1 and length are out, 0 and length - 1 are in', () => {
    expect(idxNotices('Serial.println(p[-1]);')).toBe(1);
    expect(idxNotices('Serial.println(a[3]);')).toBe(1);
    expect(idxNotices('Serial.println(a[0]); Serial.println(a[2]);')).toBe(0);
  });
  it('an int array read through a float pointer cast is refused', () => {
    const r = runG('esp32-s3', '', 'int a[2] = {1, 2}; float* f = (float*)a; Serial.println(f[0]);');
    expect(r.notices.filter((x) => /pointer cast/.test(x)).length).toBe(1);
  });
});

describe('printf %o and zero padding', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: %o octal, and zero padding goes after the sign and the 0x prefix`, () => {
      const r = runG(board, '', 'char b[96]; sprintf(b, "%o|%#o|%5o|%05d|%06d|%+05d", 8, 8, 64, -42, 42, 42); Serial.println(b); sprintf(b, "%#08x|%#x|%08X", 255, 255, 48879); Serial.println(b);');
      expect(r.out).toEqual(['10|010|  100|-0042|000042|+0042', '0x0000ff|0xff|0000BEEF']);
      expect(r.notices).toEqual([]);
    });
  }
  it('esp32-s3: zero-padded negative floats keep the sign first (%06.1f of -1.5 is -001.5)', () => {
    const r = runG('esp32-s3', '', 'char b[96]; sprintf(b, "%06.1f|%08.3f|%+07.2f|%07.2f|%e", -1.5, -2.25, 3.14159, 2.5, -1234.5); Serial.println(b); sprintf(b, "%08.2e|%-8.1f|%8.1f", -12.5, -1.5, -1.5); Serial.println(b);');
    expect(r.out).toEqual(['-001.5|-002.250|+003.14|0002.50|-1.234500e+03', '-1.25e+01|-1.5    |    -1.5']);
  });
});

describe('overloads that differ in integer width or signedness', () => {
  const defs = 'void p(int v) { Serial.println("int"); }\nvoid p(long v) { Serial.println("long"); }\nvoid p(byte v) { Serial.println("byte"); }\nvoid p(unsigned int v) { Serial.println("uint"); }\nvoid p(unsigned long v) { Serial.println("ulong"); }';
  it('arduino-uno: int / long / byte / unsigned overloads are chosen by the argument type', () => {
    const r = runG('arduino-uno', defs, 'int i = 1; long l = 2; byte b = 3; unsigned int u = 4; unsigned long ul = 5; p(i); p(l); p(b); p(u); p(ul); p(100000L); p(7); p(7u); p(7UL);');
    expect(r.out).toEqual(['int', 'long', 'byte', 'uint', 'ulong', 'long', 'int', 'uint', 'ulong']);
    expect(r.notices).toEqual([]);
  });
  it('esp32-s3: byte / int / unsigned overloads are chosen by the argument type', () => {
    const r = runG('esp32-s3', 'void p(int v) { Serial.println("int"); }\nvoid p(byte v) { Serial.println("byte"); }\nvoid p(unsigned int v) { Serial.println("uint"); }\nvoid p(int64_t v) { Serial.println("i64"); }', 'int i = 1; byte b = 3; unsigned int u = 4; p(i); p(b); p(u); p(9); p(9u);');
    expect(r.out).toEqual(['int', 'byte', 'uint', 'int', 'uint']);
  });
});

describe('overload promotion preference', () => {
  it('arduino-uno: a byte or int8_t argument picks the nearest wider overload, a long argument with only int/unsigned int overloads takes the same-width-or-narrowing best', () => {
    const r = runG('arduino-uno', 'void q(long v) { Serial.println("long"); }\nvoid q(int v) { Serial.println("int"); }\nvoid w(long v) { Serial.println("wlong"); }\nvoid w(byte v) { Serial.println("wbyte"); }', 'byte b = 1; int8_t s = 2; q(b); q(s); w(7); long l = 3; q(l);');
    expect(r.out).toEqual(['int', 'int', 'wlong', 'long']);
  });
});

describe('overload narrowing preference', () => {
  it('arduino-uno: a long argument with only byte and int overloads takes the closer int', () => {
    const r = runG('arduino-uno', 'void n(byte v) { Serial.println("nbyte"); }\nvoid n(int v) { Serial.println("nint"); }', 'long l = 3; n(l);');
    expect(r.out).toEqual(['nint']);
  });
});

describe('printf zero value with precision 0 and octal edge cases', () => {
  const pf = (board: string, f: string, ...a: string[]) => run(board, `char b[40]; snprintf(b, 40, "${f}", ${a.join(', ')}); Serial.print("["); Serial.print(b); Serial.println("]");`).out;
  it('esp32: %.0d %.0u %.0x %.0o of 0 print nothing', () => {
    expect(pf('esp32', '%.0d|%.0u|%.0x|%.0o|%.0X', '0', '0', '0', '0', '0')).toEqual(['[||||]']);
  });
  it('esp32: a non-zero value with %.0d still prints, and %.0d with width pads blanks', () => {
    expect(pf('esp32', '%.0d|%3.0d|%.0x', '5', '0', '10')).toEqual(['[5|   |a]']);
  });
  it('esp32: %+.0d of 0 prints just the sign', () => {
    expect(pf('esp32', '%+.0d', '0')).toEqual(['[+]']);
  });
  it('esp32: %#o of 0 is 0 and %#.0o of 0 is 0', () => {
    expect(pf('esp32', '%#o|%#.0o|%#o', '0', '0', '8')).toEqual(['[0|0|010]']);
  });
  it('uno: %o of -1 wraps to 16-bit unsigned (177777), esp32 to 32-bit (37777777777), %lo on uno is 32-bit', () => {
    expect(pf('arduino-uno', '%o', '-1')).toEqual(['[177777]']);
    expect(pf('esp32', '%o', '-1')).toEqual(['[37777777777]']);
    expect(pf('arduino-uno', '%lo', '-1L')).toEqual(['[37777777777]']);
  });
});


describe('pointer cast width table, one case per run', () => {
  const castNotices = (board: string, decl: string, cast: string) => runG(board, '', `${decl} void* v = (void*)0; ${cast}`).notices.filter((x) => /pointer cast/.test(x)).length;
  it('char/byte is width 1 and short/int16_t is width 2: crossing them is refused, matching is fine', () => {
    expect(castNotices('esp32-s3', 'uint8_t a[4] = {1,2,3,4};', 'uint16_t* p = (uint16_t*)a; Serial.println(p[0]);')).toBe(1);
    expect(castNotices('esp32-s3', 'uint16_t a[4] = {1,2,3,4};', 'uint8_t* p = (uint8_t*)a; Serial.println(p[0]);')).toBe(1);
    expect(castNotices('esp32-s3', 'int16_t a[4] = {1,2,3,4};', 'short* p = (short*)a; Serial.println(p[0]);')).toBe(0);
    expect(castNotices('esp32-s3', 'char a[4] = {1,2,3,4};', 'uint8_t* p = (uint8_t*)a; Serial.println(p[0]);')).toBe(0);
    expect(castNotices('esp32-s3', 'int8_t a[4] = {1,2,3,4};', 'char* p = (char*)a; Serial.println((int)p[0]);')).toBe(0);
  });
  it('double is 4 bytes on AVR and 8 elsewhere', () => {
    expect(castNotices('arduino-uno', 'float a[2] = {1.5, 2.5};', 'double* p = (double*)a; Serial.println(p[0]);')).toBe(0);
    expect(castNotices('esp32-s3', 'float a[2] = {1.5, 2.5};', 'double* p = (double*)a; Serial.println(p[0]);')).toBe(1);
    expect(castNotices('esp32-s3', 'double a[2] = {1.5, 2.5};', 'double* p = (double*)a; Serial.println(p[0]);')).toBe(0);
    expect(castNotices('arduino-uno', 'double a[2] = {1.5, 2.5};', 'float* p = (float*)a; Serial.println(p[0]);')).toBe(0);
  });
  it('a same-width cast of an offset pointer keeps the offset', () => {
    const r = runG('esp32-s3', '', 'uint8_t a[4] = {10, 20, 30, 40}; uint8_t* p = a + 1; int8_t* q = (int8_t*)p; Serial.println(q[0]); Serial.println(*(uint8_t*)(a + 2));');
    expect(r.out).toEqual(['20', '30']);
  });
});

describe('overloads follow C++ ranking: exact, promotion, conversion', () => {
  const call = (board: string, defs: string, body: string) => runG(board, defs, body);
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: a char literal promotes to int, not to uint8_t`, () => {
      const r = call(board, 'void g(uint8_t v) { Serial.println("u8"); }\nvoid g(int v) { Serial.println("int"); }', "g('a'); char c = 'b'; g(c);");
      expect(r.out).toEqual(['int', 'int']);
    });
    it(`${board}: a byte variable promotes to int, not to a wider or unsigned type`, () => {
      const r = call(board, 'void q(uint32_t v) { Serial.println("u32"); }\nvoid q(int v) { Serial.println("int"); }\nvoid h(int16_t v) { Serial.println("i16"); }\nvoid h(int32_t v) { Serial.println("i32"); }', 'byte b = 1; q(b); uint8_t u = 2; q(u);');
      expect(r.out).toEqual(['int', 'int']);
    });
  }
  it('esp32: long and int are distinct types at equal width', () => {
    const r = call('esp32-s3', 'void f(int v) { Serial.println("int"); }\nvoid f(long v) { Serial.println("long"); }\nvoid f(unsigned v) { Serial.println("uint"); }', 'long l = 5; f(5L); f(l); f(5); f(5u); int i = 1; f(i);');
    expect(r.out).toEqual(['long', 'long', 'int', 'uint', 'int']);
  });
  it('esp32: an int literal picks the exact int overload over long and unsigned long', () => {
    const r = call('esp32-s3', 'void m(unsigned long v) { Serial.println("ulong"); }\nvoid m(long v) { Serial.println("long"); }\nvoid m(int v) { Serial.println("int"); }', 'm(5); m(5UL); m(5L);');
    expect(r.out).toEqual(['int', 'ulong', 'long']);
  });
  it('arduino-uno: int16_t is int and a long stays long', () => {
    const r = call('arduino-uno', 'void f(int v) { Serial.println("int"); }\nvoid f(long v) { Serial.println("long"); }', 'int16_t a = 1; f(a); f(5L); f(7);');
    expect(r.out).toEqual(['int', 'long', 'int']);
  });
  it('a call that C++ would reject as ambiguous still runs but gives a notice', () => {
    const r = call('esp32-s3', 'void w(long v) { Serial.println("wlong"); }\nvoid w(byte v) { Serial.println("wbyte"); }', 'w(7);');
    expect(r.out).toEqual(['wlong']);
    expect(r.notices.filter((x) => /ambiguous overload/.test(x)).length).toBe(1);
  });
  it('an exact or promoted call gives no ambiguity notice', () => {
    const r = call('esp32-s3', 'void q(uint32_t v) { Serial.println("u32"); }\nvoid q(int v) { Serial.println("int"); }', 'byte b = 1; q(b); q(5); uint32_t w = 3; q(w);');
    expect(r.notices.filter((x) => /ambiguous overload/.test(x)).length).toBe(0);
  });
});

describe('overload ranking on AVR aliases', () => {
  it('arduino-uno: an int literal is an exact match for an int16_t parameter, so no ambiguity against byte', () => {
    const r = runG('arduino-uno', 'void k(int16_t v) { Serial.println("i16"); }\nvoid k(byte v) { Serial.println("byte"); }\nvoid z(uint16_t v) { Serial.println("u16"); }\nvoid z(byte v) { Serial.println("zbyte"); }', 'k(7); unsigned int u = 3; z(u);');
    expect(r.out).toEqual(['i16', 'u16']);
    expect(r.notices.filter((x) => /ambiguous overload/.test(x)).length).toBe(0);
  });
});

describe('overload ranking pins', () => {
  const o = (board: string, defs: string, body: string) => runG(board, defs, body).out;
  it('esp32: int16_t and uint16_t variables promote to int, ahead of an earlier long overload', () => {
    const defs = 'void f(long v) { Serial.println("long"); }\nvoid f(int v) { Serial.println("int"); }';
    expect(o('esp32-s3', defs, 'int16_t a = 1; f(a);')).toEqual(['int']);
    expect(o('esp32-s3', defs, 'uint16_t a = 1; f(a);')).toEqual(['int']);
  });
  it('a byte variable and a uint8_t variable are exact for uint8_t and promote to int', () => {
    const defs = 'void f(int v) { Serial.println("int"); }\nvoid f(uint8_t v) { Serial.println("u8"); }';
    expect(o('esp32-s3', defs, 'byte b = 1; f(b); uint8_t u = 2; f(u);')).toEqual(['u8', 'u8']);
    const d2 = 'void g(long v) { Serial.println("long"); }\nvoid g(int v) { Serial.println("int"); }';
    expect(o('esp32-s3', d2, 'byte b = 1; g(b); uint8_t u = 2; g(u);')).toEqual(['int', 'int']);
  });
  it('a char literal and a char variable pick the char overload over an earlier int overload', () => {
    const defs = 'void g(int v) { Serial.println("int"); }\nvoid g(char v) { Serial.println("char"); }';
    expect(o('esp32-s3', defs, "g('a'); char c = 'b'; g(c); g(65);")).toEqual(['char', 'char', 'int']);
    expect(o('arduino-uno', defs, "g('a');")).toEqual(['char']);
  });
});

describe('array writes outside the array are loud and dropped', () => {
  const wn = (body: string, board = 'esp32-s3') => runG(board, '', `int a[3] = {1, 2, 3}; int* p = a; ${body}`);
  const cnt = (r: { notices: string[] }) => r.notices.filter((x) => /array index write/.test(x)).length;
  it('a[3] = 9 and a[-1] = 9 give a notice and leave the array alone', () => {
    const r = wn('a[3] = 9; Serial.println(a[0] + a[1] + a[2]); Serial.println(sizeof(a) / sizeof(a[0]));');
    expect(cnt(r)).toBe(1);
    expect(r.out.slice(-2)).toEqual(['6', '3']);
    expect(cnt(wn('a[-1] = 9;'))).toBe(1);
  });
  it('compound, increment and pointer-based writes outside are loud too', () => {
    expect(cnt(wn('a[3] += 2;'))).toBe(1);
    expect(cnt(wn('a[3]++;'))).toBe(1);
    expect(cnt(wn('p[3] = 1;'))).toBe(1);
    expect(wn('*(p + 3) = 1;').notices.filter((x) => /write through a pointer/.test(x)).length).toBe(1);
  });
  it('in-bounds writes (first and last element) are silent and land', () => {
    const r = wn('a[0] = 7; a[2] = 8; a[1]++; Serial.println(a[0]); Serial.println(a[1]); Serial.println(a[2]); p[2] = 5; Serial.println(a[2]);');
    expect(cnt(r)).toBe(0);
    expect(r.out).toEqual(['7', '3', '8', '5']);
  });
  it('uno: the same applies on AVR', () => {
    expect(cnt(wn('a[5] = 1;', 'arduino-uno'))).toBe(1);
  });
});

describe('out-of-range access on arrays of structs and Strings (untagged arrays)', () => {
  const g = 'struct P { int x; int y; };';
  const nn = (board: string, body: string, re: RegExp) => runG(board, g, body).notices.filter((x) => re.test(x)).length;
  for (const board of ['esp32-s3', 'arduino-uno']) {
    it(`${board}: struct array writes and reads outside are loud, inside are silent`, () => {
      expect(nn(board, 'P s[2]; s[2].x = 1;', /array index/)).toBe(1);
      expect(nn(board, 'P s[2]; s[-1].x = 1;', /array index/)).toBe(1);
      expect(nn(board, 'P s[2]; s[2] = s[0];', /array index write/)).toBe(1);
      expect(nn(board, 'P s[2]; Serial.println(s[2].x);', /array index read/)).toBe(1);
      const r = runG(board, g, 'P s[2]; s[1].x = 4; s[0] = s[1]; Serial.println(s[0].x); Serial.println(s[1].x);');
      expect(r.notices.filter((x) => /array index/.test(x)).length).toBe(0);
      expect(r.out).toEqual(['4', '4']);
    });
    it(`${board}: String array writes and reads outside are loud, inside are silent`, () => {
      expect(nn(board, 'String t[2]; t[5] = "a";', /array index write/)).toBe(1);
      expect(nn(board, 'String t[2]; Serial.println(t[2]);', /array index read/)).toBe(1);
      const r = runG(board, '', 'String t[2]; t[1] = "hi"; Serial.println(t[1]);');
      expect(r.notices.filter((x) => /array index/.test(x)).length).toBe(0);
      expect(r.out).toEqual(['hi']);
    });
  }
});

describe('std containers are loud, and String character writes work', () => {
  const nt = (r: { notices: string[] }, re: RegExp) => r.notices.filter((x) => re.test(x)).length;
  for (const board of ['esp32-s3', 'arduino-uno']) {
    it(`${board}: std::vector use gives one loud notice naming it (the container is not modelled)`, () => {
      const r = runG(board, '#include <vector>', 'std::vector<int> v; v.push_back(1); v[0] = 7; Serial.println(v.size());');
      expect(nt(r, /std::vector/)).toBe(1);
    });
    it(`${board}: other std containers are named too, plain code has no such notice`, () => {
      expect(nt(runG(board, '', 'std::map<int, int> m; m[1] = 2;'), /std::map/)).toBe(1);
      expect(nt(runG(board, 'using namespace std;', 'vector<int> q; q.push_back(2);'), /std::vector/)).toBe(1);
      expect(nt(runG(board, '', 'int a[3] = {1,2,3}; Serial.println(a[1]); // std::vector<int> only in a comment'), /std::/)).toBe(0);
      expect(nt(runG(board, '', 'std::vector<int> a; std::vector<int> b; a.push_back(1); b.push_back(2);'), /std::vector/)).toBe(1);
      expect(nt(runG(board, '', 'int x = std::setfoo;'), /std::set is not/)).toBe(0);
      expect(nt(runG(board, '', 'int vector = 3; int x = vector < 4; Serial.println(x);'), /std::/)).toBe(0);
    });
    it(`${board}: s[i] = c on a String changes that character`, () => {
      const r = runG(board, '', "String s = \"abc\"; s[1] = 'X'; Serial.println(s); s[0] = (char)89; Serial.println(s); s[2] += 1; Serial.println(s); s[2]++; Serial.println(s); Serial.println(s.length());");
      expect(r.out).toEqual(['aXc', 'YXc', 'YXd', 'YXe', '3']);
      expect(r.notices).toEqual([]);
    });
    it(`${board}: a String write outside the length is dropped with a notice, as is a write into a String element of an array`, () => {
      const r = runG(board, '', "String s = \"abc\"; s[5] = 'X'; s[-1] = 'Y'; s[3] = 'Z'; Serial.println(s); Serial.println(s.length());");
      expect(r.out).toEqual(['abc', '3']);
      expect(nt(r, /String index write/)).toBe(1);
      const t = runG(board, '', "String t[2]; t[1] = \"ab\"; t[1][0] = 'X'; Serial.println(t[1]);");
      expect(nt(t, /String index write/)).toBe(1);
    });
    it(`${board}: writing through a string literal pointer is refused loudly`, () => {
      const r = runG(board, '', "const char* p = \"abc\"; p[1] = 'X'; Serial.println(p);");
      expect(r.out).toEqual(['abc']);
      expect(nt(r, /String index write|string literal/)).toBe(1);
    });
  }
});

describe('std container notice: every name, spacing, and no false positives under using namespace std', () => {
  const names = ['vector', 'map', 'unordered_map', 'set', 'unordered_set', 'multimap', 'deque', 'list', 'queue', 'stack', 'array', 'optional', 'function', 'pair', 'tuple'];
  const cnt = (g: string, body: string, nm: string) => runG('esp32-s3', g, body).notices.filter((x) => x.includes(`std::${nm} is not implemented`)).length;
  for (const nm of names) {
    it(`std::${nm}< is reported once, with odd spacing too`, () => {
      expect(cnt('', `std::${nm}<int> a; std::${nm}<int> b;`, nm)).toBe(1);
      expect(cnt('', `std ::${nm} <int> a;`, nm)).toBe(1);
      expect(cnt('', `std::\n${nm}\n<int> a;`, nm)).toBe(1);
    });
    it(`${nm}<int> x; under using namespace std is reported, a comparison of a variable named ${nm} is not`, () => {
      expect(cnt('using namespace std;', `${nm}<int> x;`, nm)).toBe(1);
      expect(cnt('using namespace std;', `int ${nm} = 2; int n = 7; int m = 1; if (${nm} < n) { Serial.println(1); } bool ok = ${nm} < n && n > m;`, nm)).toBe(0);
    });
  }
  it('declarator shapes after the closing > are recognised, a scope-qualified or member name and a bare name without using namespace std are not', () => {
    expect(cnt('using namespace std;', 'vector<int>* p = 0;', 'vector')).toBe(1);
    expect(cnt('using namespace std;', 'int f(vector<int>& r) { return 0; }', 'vector')).toBe(1);
    expect(cnt('using namespace std;', 'auto q = vector<int>{1, 2};', 'vector')).toBe(1);
    expect(cnt('using namespace std;', 'mylib::vector<int> x;', 'vector')).toBe(0);
    expect(cnt('', 'vector<int> x;', 'vector')).toBe(0);
  });
  it('a function-typed template argument is recognised under using namespace std', () => {
    expect(cnt('using namespace std;', 'function<void(int)> f;', 'function')).toBe(1);
    expect(cnt('using namespace std;', 'map<int, vector<int>> m;', 'map')).toBe(1);
  });
});

describe('using std::name; makes just that bare name a std container', () => {
  const names = ['vector', 'map', 'unordered_map', 'set', 'unordered_set', 'multimap', 'deque', 'list', 'queue', 'stack', 'array', 'optional', 'function', 'pair', 'tuple'];
  const cnt = (g: string, body: string, nm: string) => runG('esp32-s3', g, body).notices.filter((x) => x.includes(`std::${nm} is not implemented`)).length;
  for (const nm of names) {
    it(`using std::${nm}; then ${nm}<int> x; is reported, a variable named ${nm} is not`, () => {
      expect(cnt(`using std::${nm};`, `${nm}<int> x;`, nm)).toBe(1);
      expect(cnt(`using std :: ${nm} ;`, `${nm}<int> x;`, nm)).toBe(1);
      expect(cnt(`using std::${nm};`, `int ${nm} = 2; int n = 7; int m = 1; bool ok = ${nm} < n && n > m;`, nm)).toBe(0);
    });
  }
  it('only the named container counts', () => {
    expect(cnt('using std::vector;', 'map<int, int> m;', 'map')).toBe(0);
    expect(cnt('using std::string;', 'vector<int> v;', 'vector')).toBe(0);
    expect(cnt('using std::vector;', 'mylib::vector<int> x;', 'vector')).toBe(0);
  });
});
