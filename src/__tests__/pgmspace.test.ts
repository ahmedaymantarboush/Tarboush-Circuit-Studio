// PROGMEM access. Flash and RAM are one address space in the simulator, so pgm_read_* is an element read and the _P string functions are the plain ones.
// Sources: avr-libc pgmspace.h semantics (pgm_read_byte reads 8 bits, pgm_read_word 16 bits little endian, pgm_read_ptr a pointer).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, g: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Pgm check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `#include <avr/pgmspace.h>\n${g}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const U = 'arduino-uno';

describe('pgm_read_*', () => {
  it('pgm_read_byte of a byte table, by &t[i] and t + i', () => {
    expect(run(U, 'const uint8_t t[] PROGMEM = {10,20,30};', 'Serial.println(pgm_read_byte(&t[2])); Serial.println(pgm_read_byte(t + 1)); Serial.println(pgm_read_byte(t));')).toEqual({ out: ['30', '20', '10'], notices: [] });
  });
  it('pgm_read_byte of a string and of a char table; a char above 127 is unsigned', () => {
    expect(run(U, 'const char msg[] PROGMEM = "hello"; const char hi[] PROGMEM = {(char)200, 1};', 'Serial.println((char)pgm_read_byte(&msg[1])); Serial.println(pgm_read_byte(&hi[0]));').out).toEqual(['e', '200']);
  });
  it('_near and _far spellings', () => {
    expect(run(U, 'const uint8_t t[] PROGMEM = {7,8};', 'Serial.println(pgm_read_byte_near(&t[1])); Serial.println(pgm_read_byte_far(&t[0]));').out).toEqual(['8', '7']);
  });
  it('pgm_read_word of a 16-bit table, and of a byte table (little endian)', () => {
    expect(run(U, 'const uint16_t w[] PROGMEM = {1000, 2000}; const uint8_t b[] PROGMEM = {0x34, 0x12, 0x78};', 'Serial.println(pgm_read_word(&w[1])); Serial.println(pgm_read_word(&b[0])); Serial.println(pgm_read_word(&b[1]));').out).toEqual(['2000', '4660', '30738']);
  });
  it('pgm_read_dword of a 32-bit table, of a 16-bit table, of a byte table', () => {
    expect(run(U, 'const uint32_t d[] PROGMEM = {100000UL, 4000000000UL}; const uint16_t w[] PROGMEM = {1, 2}; const uint8_t b[] PROGMEM = {1, 0, 0, 1};', 'Serial.println(pgm_read_dword(&d[1])); Serial.println(pgm_read_dword(&w[0])); Serial.println(pgm_read_dword(&b[0]));').out).toEqual(['4000000000', '131073', '16777217']);
  });
  it('pgm_read_float', () => {
    expect(run(U, 'const float f[] PROGMEM = {1.5, 3.0};', 'Serial.println(pgm_read_float(&f[1]));').out).toEqual(['3.00']);
  });
  it('a table of string pointers: pgm_read_ptr and pgm_read_word give the pointer', () => {
    expect(run(U, 'const char a0[] PROGMEM = "one"; const char a1[] PROGMEM = "two"; const char *const tbl[] PROGMEM = {a0, a1};', 'char b[8]; strcpy_P(b, (char*)pgm_read_ptr(&tbl[1])); Serial.println(b); strcpy_P(b, (const char*)pgm_read_word(&tbl[0])); Serial.println(b);')).toEqual({ out: ['two', 'one'], notices: [] });
  });
  it('past the end is loud and reads 0', () => {
    const r = run(U, 'const uint8_t t[] PROGMEM = {1,2};', 'Serial.println(pgm_read_byte(&t[5]));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/pgm_read_byte\(\): the simulator did not model this fully/);
  });
  it('a word read that runs off the end of a byte table is loud', () => {
    const r = run(U, 'const uint8_t t[] PROGMEM = {1,2,3};', 'Serial.println(pgm_read_word(&t[2]));');
    expect(r.notices.join('|')).toMatch(/pgm_read_word\(\): the simulator did not model this fully/);
  });
  it('the same sketch on ESP32', () => {
    expect(run('esp32-s3', 'const uint16_t w[] PROGMEM = {1000, 2000};', 'Serial.println(pgm_read_word(&w[1]));').out).toEqual(['2000']);
  });
});

describe('_P string functions', () => {
  it('strlen_P, strcpy_P, strcmp_P, strncmp_P, memcmp_P, memcpy_P', () => {
    const r = run(U, 'const char s[] PROGMEM = "abcdef";', 'char b[10]; strcpy_P(b, s); Serial.println(b); Serial.println(strlen_P(s)); Serial.println(strcmp_P("abcdef", s)); Serial.println(strncmp_P("abcxyz", s, 3)); Serial.println(memcmp_P("ab", s, 2)); uint8_t c[3]; memcpy_P(c, s, 3); Serial.println(c[2]);');
    expect(r).toEqual({ out: ['abcdef', '6', '0', '0', '0', '99'], notices: [] });
  });
  it('strcmp_P orders like strcmp', () => {
    const r = run(U, 'const char s[] PROGMEM = "abc";', 'Serial.println(strcmp_P("abd", s) > 0); Serial.println(strcmp_P("abb", s) < 0); Serial.println(strcasecmp_P("ABC", s));');
    expect(r.out).toEqual(['1', '1', '0']);
  });
  it('strncpy_P and strcat_P', () => {
    const r = run(U, 'const char s[] PROGMEM = "xyz";', 'char b[10] = "ab"; strcat_P(b, s); Serial.println(b); char c[10]; strncpy_P(c, s, 2); c[2] = 0; Serial.println(c);');
    expect(r.out).toEqual(['abxyz', 'xy']);
  });
});

describe('pointer table sizeof', () => {
  it('sizeof a table of 2 pointers is 4 on AVR and 8 on ESP32', () => {
    const g = 'const char a0[] PROGMEM = "one"; const char a1[] PROGMEM = "two"; const char *const tbl[] PROGMEM = {a0, a1};';
    expect(run(U, g, 'Serial.println(sizeof(tbl));').out).toEqual(['4']);
    expect(run('esp32-s3', g, 'Serial.println(sizeof(tbl));').out).toEqual(['8']);
  });
});

describe('more pgm cases', () => {
  it('pgm_read_float returns a float', () => {
    expect(run(U, 'const float f[] PROGMEM = {1.5, 3.0};', 'Serial.println(pgm_read_float(&f[1]));').out).toEqual(['3.00']);
  });
  it('word from signed int8 bytes masks each byte', () => {
    expect(run(U, 'const int8_t t[] PROGMEM = {-1, 1};', 'Serial.println(pgm_read_word(&t[0]));').out).toEqual(['511']);
  });
  it('strncasecmp_P compares case-insensitively', () => {
    const r = run(U, 'const char s[] PROGMEM = "abcX";', 'Serial.println(strncasecmp_P("ABCy", s, 3)); Serial.println(strncasecmp_P("ABCy", s, 4) < 0);');
    expect(r).toEqual({ out: ['0', '0'], notices: [] });
  });
  it('strrchr_P and memchr_P stay loud under their base names', () => {
    expect(run(U, 'const char s[] PROGMEM = "abca";', 'Serial.println(strrchr_P(s, 97) != 0);').notices.join('|')).toMatch(/strrchr\(\): the simulator did not model this fully/);
    expect(run(U, 'const char s[] PROGMEM = "abca";', 'Serial.println(memchr_P(s, 98, 4) != 0);').notices.join('|')).toMatch(/memchr\(\): the simulator did not model this fully/);
  });
});

describe('alias and width cases', () => {
  it('strcasecmp_P compares case-insensitively and orders', () => {
    const r = run(U, 'const char s[] PROGMEM = "abc";', 'Serial.println(strcasecmp_P("ABC", s)); Serial.println(strcasecmp_P("ABD", s) > 0); Serial.println(strcasecmp_P("AB", s) < 0);');
    expect(r).toEqual({ out: ['0', '1', '1'], notices: [] });
  });
  it('pgm_read_dword of a uint32_t table above 65535 keeps the whole value', () => {
    expect(run(U, 'const uint32_t t[] PROGMEM = {70000UL, 4000000000UL};', 'Serial.println(pgm_read_dword(&t[0])); Serial.println(pgm_read_dword(&t[1]));')).toEqual({ out: ['70000', '4000000000'], notices: [] });
  });
  it('pgm_read_word of a uint32_t table is truncated to 16 bits', () => {
    expect(run(U, 'const uint32_t t[] PROGMEM = {70000UL};', 'Serial.println(pgm_read_word(&t[0]));').out).toEqual(['4464']);
  });
});

describe('pointer before the start of an array is loud', () => {
  const T = 'const uint8_t t[] PROGMEM = {5,6,7};';
  it('pgm_read_byte(&t[-1])', () => {
    const r = run(U, T, 'Serial.println(pgm_read_byte(&t[-1]));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/pgm_read_byte\(\): the simulator did not model this fully/);
  });
  it('pgm_read_byte(t - 1)', () => {
    const r = run(U, T, 'Serial.println(pgm_read_byte(t - 1));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/pgm_read_byte\(\): the simulator did not model this fully/);
  });
  it('a plain library call with a pointer before the array, strlen(s - 1)', () => {
    const r = run(U, '', 'char s[] = "abc"; Serial.println(strlen(s - 1));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/strlen\(\): the simulator did not model this fully/);
  });
  it('a pointer well past the end is loud, strlen(s + 10)', () => {
    const r = run(U, '', 'char s[] = "abc"; Serial.println(strlen(s + 10));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/strlen\(\): the simulator did not model this fully/);
  });
  it('a pointer one past the end is still allowed for a library call (empty string)', () => {
    expect(run(U, '', 'char s[] = "abc"; Serial.println(strlen(s + 4));').notices).toEqual([]);
  });
  it('in-range offsets still work: pgm_read_byte(&t[2])', () => {
    expect(run(U, T, 'Serial.println(pgm_read_byte(&t[2]));')).toEqual({ out: ['7'], notices: [] });
  });
});

describe('strstr_P', () => {
  it('is loud like strstr (pointer result not representable)', () => {
    const r = run(U, 'const char s[] PROGMEM = "abcdef";', 'Serial.println(strstr_P(s, "cd") != 0);');
    expect(r.notices.join('|')).toMatch(/strstr\(\): the simulator did not model this fully/);
  });
});

describe('const pointer declarations', () => {
  it('char *const and const char *const parse as declarations', () => {
    expect(run(U, '', 'const char *const p = "hi"; char *const q = (char*)"yo"; Serial.println(p); Serial.println(q);')).toEqual({ out: ['hi', 'yo'], notices: [] });
  });
});
