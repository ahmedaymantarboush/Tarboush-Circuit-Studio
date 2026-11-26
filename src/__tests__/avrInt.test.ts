// Board-dependent int: 16 bits on AVR (Uno), 32 bits on ESP32. Wraps stored values and arithmetic results; sizeof follows the board.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, globals: string, body: string, steps = 3) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Width check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < steps; i++) e.step(20);
  const logs = e.getSerialLogs() as Record<string, string>;
  return (Object.values(logs)[0] ?? '').split(/\r?\n/).filter(Boolean);
}
const uno = (g: string, b: string) => run('arduino-uno', g, b);
const esp = (g: string, b: string) => run('esp32-s3', g, b);

describe('Uno: int is 16 bits', () => {
  it('stored int wraps', () => {
    expect(uno('', 'int x=32767; x++; Serial.println(x);')).toEqual(['-32768']);
  });
  it('unsigned long is 32 bits and wraps at 2^32', () => {
    expect(uno('', 'unsigned long m=4294967295UL; m++; Serial.println(m); unsigned int w=65535; w++; Serial.println(w);')).toEqual(['0', '0']);
  });
  it('64-bit types are not wrapped', () => {
    expect(uno('', 'long long x=5000000000LL; Serial.println(x);')).toEqual(['5000000000']);
  });
  it('arithmetic on ints overflows in the expression: 30000+5000 is -30536', () => {
    expect(uno('', 'int a=30000; int b=5000; Serial.println(a+b); Serial.println(a*2);')).toEqual(['-30536', '-5536']);
  });
  it('1000*60 with int literals overflows; a long operand does not', () => {
    expect(uno('', 'Serial.println(1000*60); long l=1000; Serial.println(l*60); Serial.println(1000L*60);')).toEqual(['-5536', '60000', '60000']);
  });
  it('sizeof follows the board', () => {
    expect(uno('', 'int i=0; Serial.println(sizeof(int)); Serial.println(sizeof(i)); Serial.println(sizeof(long)); uint8_t u=0; Serial.println(sizeof(u));')).toEqual(['2', '2', '4', '1']);
  });
});
describe('ESP32: int is 32 bits', () => {
  it('30000+5000 does not overflow, 2^31 does', () => {
    expect(esp('', 'int a=30000; int b=5000; Serial.println(a+b); int big=2147483647; Serial.println(big+1); Serial.println(sizeof(int));')).toEqual(['35000', '-2147483648', '4']);
  });
});

describe('Uno: survivors and element/function arithmetic', () => {
  it('sizeof of multi-word types and arrays', () => {
    expect(uno('', 'Serial.println(sizeof(unsigned long)); Serial.println(sizeof(long long)); Serial.println(sizeof(unsigned char)); Serial.println(sizeof(unsigned short)); Serial.println(sizeof(long int)); int a[5]; Serial.println(sizeof(a)); long b[3]; Serial.println(sizeof(b));')).toEqual(['4', '8', '1', '2', '4', '10', '12']);
  });
  it('size_t is 2 bytes on AVR and 4 on ESP32', () => {
    expect(uno('', 'Serial.println(sizeof(size_t));')).toEqual(['2']);
    expect(esp('', 'Serial.println(sizeof(size_t));')).toEqual(['4']);
  });
  it('an int array element adds like an int; a long array element does not wrap', () => {
    expect(uno('int a[2]={30000,5000}; long b[2]={30000,5000};', 'Serial.println(a[0]+a[1]); Serial.println(b[0]+b[1]);')).toEqual(['-30536', '35000']);
  });
  it('function results follow their return type', () => {
    expect(uno('int f(){ return 30000; } long g(){ return 30000; }', 'Serial.println(f()+f()); Serial.println(g()+g());')).toEqual(['-5536', '60000']);
  });
  it('literal range: 32767+1 is int and wraps, 32768+1 is long and does not', () => {
    expect(uno('', 'Serial.println(32767+1); Serial.println(32768+1);')).toEqual(['-32768', '32769']);
  });
  it('unsigned arithmetic below zero wraps (guard does not skip negatives)', () => {
    expect(uno('', 'unsigned int u=0; Serial.println(u-1);')).toEqual(['65535']);
  });
  it('shift keeps the kind of its left operand', () => {
    expect(uno('', 'int one=1; Serial.println(one<<15); Serial.println(1L<<15);')).toEqual(['-32768', '32768']);
  });
  it('micros() is long: adding to it does not wrap', () => {
    const out = run('arduino-uno', '', 'delay(100); Serial.println(micros()+20000);', 10);
    expect(Number(out[0])).toBeGreaterThan(100000);
  });
});

describe('struct member assignment truncates and wraps by member type', () => {
  const S = 'struct Q { int a; uint8_t b; short c; char d; float f; };';
  it('int member stores 3 for 3.7', () => {
    expect(esp(S, 'Q q; q.a = 3.7; Serial.println(q.a);')).toEqual(['3']);
  });
  it('uint8 member wraps', () => {
    expect(esp(S, 'Q q; q.b = 300; Serial.println(q.b); q.b = 255; q.b++; Serial.println(q.b);')).toEqual(['44', '0']);
  });
  it('short member wraps at 16 bits, int member at 16 bits on Uno', () => {
    expect(esp(S, 'Q q; q.c = 40000; Serial.println(q.c);')).toEqual(['-25536']);
    expect(uno(S, 'Q q; q.a = 32767; q.a++; Serial.println(q.a);')).toEqual(['-32768']);
  });
  it('float member keeps decimals; copied struct keeps member types', () => {
    expect(esp(S, 'Q q; q.f = 2.5; Serial.println(q.f); Q r = q; r.b = 256; Serial.println(r.b);')).toEqual(['2.50', '0']);
  });
});

describe('++/-- on struct members and array elements', () => {
  it('member and element increments take effect and return old/new values', () => {
    expect(esp('struct P { int n; };', 'P p; p.n = 5; int o = p.n++; Serial.println(o); Serial.println(p.n); Serial.println(--p.n); int a[2] = {1,2}; a[1]++; Serial.println(a[1]);')).toEqual(['5', '6', '5', '3']);
  });
});

describe('array length idiom, element ++ and compound wrap, struct initialisers', () => {
  it('sizeof(a)/sizeof(a[0]) on Uno', () => {
    expect(uno('int g[4];', 'int a[10]; byte b[6]; int c[] = {1,2,3}; Serial.println(sizeof(a)/sizeof(a[0])); Serial.println(sizeof(b)/sizeof(b[0])); Serial.println(sizeof(c)/sizeof(c[0])); Serial.println(sizeof(g)/sizeof(g[0])); Serial.println(sizeof(a[0]));')).toEqual(['10', '6', '3', '4', '2']);
  });
  it('2D array: sizeof(m[0]) is one row', () => {
    expect(uno('', 'int m[3][4]; Serial.println(sizeof(m[0])); Serial.println(sizeof(m[0][0]));')).toEqual(['8', '2']);
  });
  it('array element ++ and += wrap by element type', () => {
    expect(esp('', 'uint8_t a[2] = {255, 250}; a[0]++; a[1] += 10; Serial.println(a[0]); Serial.println(a[1]);')).toEqual(['0', '4']);
    expect(uno('', 'int a[1] = {32767}; a[0]++; Serial.println(a[0]);')).toEqual(['-32768']);
  });
  it('struct initialiser values wrap and truncate by member type', () => {
    expect(esp('struct Q { int a; uint8_t b; };', 'Q q = {3.7, 300}; Serial.println(q.a); Serial.println(q.b);')).toEqual(['3', '44']);
    expect(esp('struct Q { int a; uint8_t b; };', 'Q q = {.b = 257, .a = -2.9}; Serial.println(q.a); Serial.println(q.b);')).toEqual(['-2', '1']);
  });
  it('sizeof(long) is 4 and size_t is 2 on AVR; float to int truncates toward zero', () => {
    expect(uno('', 'Serial.println(sizeof(long)); Serial.println(sizeof(size_t)); int x = 3.9; int y = -3.9; Serial.println(x); Serial.println(y);')).toEqual(['4', '2', '3', '-3']);
  });
});

describe('array initialisers take the element type; sizeof of strings and 2D arrays', () => {
  it('uint8 / int / short array initialisers wrap and truncate', () => {
    expect(esp('', 'uint8_t a[2] = {300, 1}; Serial.println(a[0]); Serial.println(a[1]); int b[2] = {3.7, -2.9}; Serial.println(b[0]); Serial.println(b[1]);')).toEqual(['44', '1', '3', '-2']);
    expect(esp('', 'int16_t s[1] = {40000}; Serial.println(s[0]);')).toEqual(['-25536']);
  });
  it('2D initialiser wraps every element; Uno int is 16 bits', () => {
    expect(esp('', 'uint8_t m[2][2] = {{300, 1}, {257, 2}}; Serial.println(m[0][0]); Serial.println(m[1][0]);')).toEqual(['44', '1']);
    expect(uno('', 'int a[2] = {40000, 1}; Serial.println(a[0]);')).toEqual(['-25536']);
  });
  it('float arrays keep their values', () => {
    expect(esp('', 'float f[2] = {1.5, 2}; Serial.println(f[0]);')).toEqual(['1.50']);
  });
  it('char s[] = "hello": sizeof 6, strlen 5; explicit size keeps its size', () => {
    expect(uno('', 'char s[] = "hello"; Serial.println(sizeof(s)); Serial.println(strlen(s)); char t[10] = "hi"; Serial.println(sizeof(t));')).toEqual(['6', '5', '10']);
  });
  it('2D sizeof: whole array, row count, columns', () => {
    expect(uno('', 'int a[3][4]; Serial.println(sizeof(a)); Serial.println(sizeof(a)/sizeof(a[0])); Serial.println(sizeof(a[0])/sizeof(a[0][0]));')).toEqual(['24', '3', '4']);
  });
});

describe('signed char is a number, and sizeof(pointer)', () => {
  it('signed char wraps at 8 bits and prints as a number', () => {
    expect(uno('', 'signed char c = 200; Serial.println(c); signed char d = 127; d++; Serial.println(d);')).toEqual(['-56', '-128']);
  });
  it('signed char arrays, struct members and casts wrap', () => {
    expect(uno('struct S { signed char v; };', 'signed char a[2] = {200, 3}; a[1] += 130; Serial.println(a[0]); Serial.println(a[1]); S s = {200}; Serial.println(s.v); Serial.println((signed char)130);')).toEqual(['-56', '-123', '-56', '-126']);
  });
  it('plain char still prints as a character, unsigned char as its code after arithmetic', () => {
    expect(uno('', 'char k = 65; Serial.println(k); unsigned char u = 255; u++; Serial.println(u);')).toEqual(['A', '0']);
  });
  it('sizeof(pointer variable) is the pointer size: 2 on Uno, 4 on ESP32', () => {
    expect(uno('', 'const char* p = "hi"; int x = 1; int* q = &x; Serial.println(sizeof(p)); Serial.println(sizeof(q));')).toEqual(['2', '2']);
    expect(esp('', 'const char* p = "hi"; Serial.println(sizeof(p)); char b[6] = "hello"; Serial.println(sizeof(b));')).toEqual(['4', '6']);
  });
});

describe('plain char signedness by chip; pointer arrays; initialiser guards', () => {
  it('Uno: plain char is signed (200 -> -56, 127++ -> -128, c<0, array element)', () => {
    expect(uno('', 'char c = 200; int x = c; Serial.println(x); char d = 127; d++; int y = d; Serial.println(y); Serial.println(c < 0); char a[2] = {200, 3}; int z = a[0]; Serial.println(z); Serial.println(a[0] < 0);')).toEqual(['-56', '-128', '1', '-56', '1']);
  });
  it('Uno: a char still prints as its character, and a char compares equal to itself', () => {
    expect(uno('', 'char k = 65; Serial.println(k); Serial.println(k == \'A\'); Serial.println(k + 1);')).toEqual(['A', '1', '66']);
  });
  it('ESP32: plain char stays unsigned (200 stays 200)', () => {
    expect(esp('', 'char c = 200; int x = c; Serial.println(x); Serial.println(c < 0);')).toEqual(['200', '0']);
  });
  it('sizeof of a pointer array: 6 for 3 pointers on Uno, 12 on ESP32', () => {
    expect(uno('', 'const char* t[3] = {"a", "b", "c"}; Serial.println(sizeof(t)); Serial.println(sizeof(t)/sizeof(t[0]));')).toEqual(['6', '3']);
    expect(esp('', 'const char* t[3] = {"a", "b", "c"}; Serial.println(sizeof(t)); Serial.println(sizeof(t[0]));')).toEqual(['12', '4']);
  });
  it('1-wide arrays and empty strings take the same paths', () => {
    expect(esp('', 'uint8_t a[1] = {300}; Serial.println(a[0]); int8_t b[1] = {200}; Serial.println(b[0]);')).toEqual(['44', '-56']);
    expect(uno('', 'char e[] = ""; Serial.println(sizeof(e)); char one[1] = ""; Serial.println(sizeof(one));')).toEqual(['1', '1']);
  });
  it('initialiser wrap by width: uint16 70000 -> 4464; float arrays keep their value', () => {
    expect(esp('', 'uint16_t w[1] = {70000}; Serial.println(w[0]); float f[1] = {300.5}; Serial.println(f[0]); bool q[2] = {5, 0}; Serial.println(q[0]);')).toEqual(['4464', '300.50', '1']);
  });
});

describe('char == int literal uses the numeric value of the char', () => {
  it('Uno: signed char 200 is -56, so == 200 is false and == -56 is true', () => {
    expect(uno('', 'char c = 200; Serial.println(c == 200); Serial.println(c == -56); Serial.println(c != 200);')).toEqual(['0', '1', '1']);
  });
  it('Uno: != and ordering follow the signed value', () => {
    expect(uno('', 'char c = 200; Serial.println(c != -56); Serial.println(c > 100); Serial.println(c < 0); Serial.println(c <= -56); Serial.println(c >= -55); Serial.println(c >= -56);')).toEqual(['0', '0', '1', '1', '0', '1']);
  });
  it('ESP32: != and ordering follow the unsigned value', () => {
    expect(esp('', 'char c = 200; Serial.println(c != 200); Serial.println(c > 100); Serial.println(c < 0);')).toEqual(['0', '1', '0']);
  });
  it('ESP32: unsigned char, == 200 is true', () => {
    expect(esp('', 'char c = 200; Serial.println(c == 200); Serial.println(c == -56);')).toEqual(['1', '0']);
  });
  it('char vs char literal and ordinary ASCII compare as before', () => {
    expect(uno('', 'char c = 65; Serial.println(c == \'A\'); Serial.println(c == 65); Serial.println(c == 66); char e = 200; Serial.println(e == e);')).toEqual(['1', '1', '0', '1']);
  });
  it('switch on a char uses the same rule', () => {
    expect(uno('', 'char c = 200; switch(c){ case 200: Serial.println("u"); break; case -56: Serial.println("s"); break; }')).toEqual(['s']);
  });
});

describe('char equality survivors: char labels in switch, char vs one-char string values', () => {
  it('switch on a char matches char labels (char vs char objects)', () => {
    expect(uno('', 'char c = \'b\'; switch(c){ case \'a\': Serial.println("A"); break; case \'b\': Serial.println("B"); break; default: Serial.println("none"); }')).toEqual(['B']);
  });
  it('char equals the first character read from a string', () => {
    expect(uno('', 'char c = \'A\'; const char* p = "A"; Serial.println(c == *p); Serial.println(c == p[0]); String s = "AB"; Serial.println(c == s.charAt(0)); Serial.println(c == s[1]);')).toEqual(['1', '1', '1', '0']);
  });
});
