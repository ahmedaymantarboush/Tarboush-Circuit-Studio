// sizeof(struct): AVR is packed (int 2, no padding), other boards align each member to its own size.
// Layout rules are generic-model and UNVERIFIED against a real compiler here.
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
const E = 'esp32-s3';
const S1 = 'struct A { char a; int b; long c; };';
const one = (b: string, g: string, expr: string) => run(b, g, `Serial.println(${expr});`);

describe('sizeof(struct)', () => {
  it('char, int, long: AVR packed 7, ESP32 padded 12', () => {
    expect(one(U, S1, 'sizeof(A)')).toEqual({ out: ['7'], notices: [] });
    expect(one(E, S1, 'sizeof(A)')).toEqual({ out: ['12'], notices: [] });
  });
  it('sizeof(struct A) and of a variable', () => {
    expect(run(U, S1, 'A v; Serial.println(sizeof(struct A)); Serial.println(sizeof(v));')).toEqual({ out: ['7', '7'], notices: [] });
    expect(run(E, S1, 'A v; Serial.println(sizeof(struct A)); Serial.println(sizeof(v));')).toEqual({ out: ['12', '12'], notices: [] });
  });
  it('typedef struct', () => {
    expect(one(E, 'typedef struct { uint8_t x; uint16_t y; } P;', 'sizeof(P)').out).toEqual(['4']);
    expect(one(U, 'typedef struct { uint8_t x; uint16_t y; } P;', 'sizeof(P)').out).toEqual(['3']);
  });
  it('pointer member: 2 bytes on AVR, 4 on ESP32 (padded to 8)', () => {
    expect(one(U, 'struct B { char a; char *p; };', 'sizeof(B)').out).toEqual(['3']);
    expect(one(E, 'struct B { char a; char *p; };', 'sizeof(B)').out).toEqual(['8']);
  });
  it('array member: buf[3] then int16_t', () => {
    expect(one(U, 'struct C { uint8_t buf[3]; int16_t x; };', 'sizeof(C)').out).toEqual(['5']);
    expect(one(E, 'struct C { uint8_t buf[3]; int16_t x; };', 'sizeof(C)').out).toEqual(['6']);
  });
  it('nested struct member: inner alignment counts', () => {
    const g = 'struct In { char a; long b; }; struct Out { char c; In i; };';
    expect(one(U, g, 'sizeof(Out)').out).toEqual(['6']);
    expect(one(E, g, 'sizeof(Out)').out).toEqual(['12']);
  });
  it('tail padding: long then char', () => {
    expect(one(E, 'struct T { long a; char b; };', 'sizeof(T)').out).toEqual(['8']);
    expect(one(U, 'struct T { long a; char b; };', 'sizeof(T)').out).toEqual(['5']);
  });
  it('interior padding: char, long, char, long', () => {
    const g = 'struct I { char a; long b; char c; long d; };';
    expect(one(E, g, 'sizeof(I)').out).toEqual(['16']);
    expect(one(U, g, 'sizeof(I)').out).toEqual(['10']);
  });
  it('2D array members multiply every dimension', () => {
    const g1 = 'struct M { char m[2][3]; short s; };';
    expect(one(U, g1, 'sizeof(M)').out).toEqual(['8']);
    expect(one(E, g1, 'sizeof(M)').out).toEqual(['8']);
    const g2 = 'struct V { int v[2][2]; char c; };';
    expect(one(U, g2, 'sizeof(V)').out).toEqual(['9']);
    expect(one(E, g2, 'sizeof(V)').out).toEqual(['20']);
    expect(one(E, 'struct W { char m[2][3][2]; };', 'sizeof(W)').out).toEqual(['12']);
  });
  it('a 2D array member keeps its shape (v[1][1] is its own cell)', () => {
    expect(run(U, 'struct V { int v[2][2]; };', 'V x; x.v[1][1] = 7; x.v[0][1] = 3; Serial.println(x.v[1][1]); Serial.println(x.v[0][1]);').out).toEqual(['7', '3']);
  });
  it('a 2D member with a non-literal dimension is loud', () => {
    const r = one(U, 'const int K = 3; struct V { char m[2][K]; };', 'sizeof(V)');
    expect(r.notices.join('|')).toMatch(/sizeof\(\): the simulator did not model this fully/);
  });
  it('8-byte members keep 8-byte alignment on ESP32-S3 and C3 (cap is 8)', () => {
    for (const b of [E, 'esp32-c3']) {
      expect(one(b, 'struct D { char c; double d; };', 'sizeof(D)').out).toEqual(['16']);
      expect(one(b, 'struct L { char c; long long l; };', 'sizeof(L)').out).toEqual(['16']);
    }
  });
  it('flexible array member is loud', () => {
    const r = one(U, 'struct X { int n; char d[]; };', 'sizeof(X)');
    expect(r.notices.join('|')).toMatch(/sizeof\(\): the simulator did not model this fully/);
  });
  it('empty struct is 1 byte (C++)', () => {
    expect(one(U, 'struct Z { };', 'sizeof(Z)').out).toEqual(['1']);
  });
  it('array of structs', () => {
    expect(run(U, S1, 'A arr[3]; Serial.println(sizeof(arr));').out).toEqual(['21']);
    expect(run(E, S1, 'A arr[3]; Serial.println(sizeof(arr)); Serial.println(sizeof(arr) / sizeof(arr[0]));').out).toEqual(['36', '3']);
  });
  it('a copy keeps its size', () => {
    expect(run(E, S1, 'A a; A b = a; Serial.println(sizeof(b));').out).toEqual(['12']);
  });
  it('bit-field struct is loud, never a wrong number', () => {
    const r = one(U, 'struct F { uint8_t a : 3; uint8_t b : 5; };', 'sizeof(F)');
    expect(r.notices.join('|')).toMatch(/bit-field/);
    expect(r.notices.join('|')).toMatch(/sizeof\(\): the simulator did not model this fully/);
    expect(r.out).toEqual(['0']);
  });
  it('struct with a nested union member is loud', () => {
    const r = one(U, 'struct G { char a; union { int i; char c; } u; };', 'sizeof(G)');
    expect(r.notices.join('|')).toMatch(/sizeof\(\): the simulator did not model this fully/);
    expect(r.out).toEqual(['0']);
  });
  it('struct with a non-literal array size is loud', () => {
    const r = one(U, '#define N 4\nconst int M = 4; struct H { char a; char b[M]; };', 'sizeof(H)');
    expect(r.notices.join('|')).toMatch(/sizeof\(\): the simulator did not model this fully/);
  });
  it('a #define array size is a literal and works', () => {
    expect(one(U, '#define N 4\nstruct H { char a; char b[N]; };', 'sizeof(H)')).toEqual({ out: ['5'], notices: [] });
  });
});
