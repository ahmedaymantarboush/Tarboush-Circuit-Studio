// isnan/isinf, NAN/INFINITY, float divide by zero, and lowercase nan/inf printing (Arduino Print and ESP-IDF printf).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function runN(board: string, globals: string, body: string): { out: string[]; notices: string[] } {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Nan check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
function run(board: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Nan check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  const logs = e.getSerialLogs() as Record<string, string>;
  return (Object.values(logs)[0] ?? '').split(/\r?\n/).filter(Boolean);
}
const esp = (b: string) => run('esp32-s3', b);

describe('NaN and infinity', () => {
  it('isnan / isinf / isfinite', () => {
    expect(esp('float t = NAN; Serial.println(isnan(t) ? "bad" : "ok"); float u = 1.5; Serial.println(isnan(u) ? "bad" : "ok"); Serial.println(isinf(INFINITY)); Serial.println(isinf(u)); Serial.println(isfinite(u));')).toEqual(['bad', 'ok', '1', '0', '1']);
  });
  it('0.0/0.0 is NaN and x/0.0 is inf', () => {
    expect(esp('float z = 0.0; float n = z / z; Serial.println(isnan(n)); float i = 1.0 / z; Serial.println(isinf(i));')).toEqual(['1', '1']);
  });
  it('integer divide by zero gives a loud notice (and 0), also modulo', () => {
    const r = runN('esp32-s3', '', 'int a = 5; int b = 0; Serial.println(a / b); Serial.println(a % b);');
    expect(r.out).toEqual(['0', '0']);
    expect(r.notices.some((n) => /Integer division by zero/.test(n))).toBe(true);
  });
  it('unknown-type operand with an int operand is an int divide: notice, never inf/nan', () => {
    const r = runN('esp32-s3', 'int f(){ return 5; } int g(){ return 0; }', 'int a = 7; Serial.println(f() / 0); Serial.println(a / g()); Serial.println(constrain(a, 0, 3) / 0);');
    expect(r.out).toEqual(['0', '0', '0']);
    expect(r.notices.some((n) => /Integer division by zero/.test(n))).toBe(true);
  });
  it('modulo by zero alone gives the notice', () => {
    const r = runN('esp32-s3', '', 'int a = 5; int b = 0; Serial.println(a % b);');
    expect(r.out).toEqual(['0']);
    expect(r.notices.some((n) => /Integer division by zero/.test(n))).toBe(true);
  });
  it('both operands unknown with a whole-number dividend: int divide, notice', () => {
    const r = runN('esp32-s3', 'int f(){ return 5; } int g(){ return 0; }', 'Serial.println(f() / g());');
    expect(r.out).toEqual(['0']);
    expect(r.notices.some((n) => /Integer division by zero/.test(n))).toBe(true);
  });
  it('both operands unknown with a fractional dividend stays float (inf)', () => {
    const r = runN('esp32-s3', 'float h(){ return 2.5; }', 'Serial.println(h() / (0 * 1.0));');
    expect(r.out).toEqual(['inf']);
  });
  it('a float operand keeps float division: inf, with no int-division notice', () => {
    const r = runN('esp32-s3', '', 'float x = 5.0; int z = 0; Serial.println(x / z); float y = 2.0; y /= 0; Serial.println(y);');
    expect(r.out).toEqual(['inf', 'inf']);
    expect(r.notices.some((n) => /Integer division by zero/.test(n))).toBe(false);
  });
  it('int /= 0 keeps the value and gives a notice', () => {
    const r = runN('esp32-s3', '', 'int a = 9; a /= 0; Serial.println(a);');
    expect(r.out).toEqual(['9']);
    expect(r.notices.some((n) => /Integer division by zero/.test(n))).toBe(true);
  });
  it('negative infinity: isinf true, isfinite false for nan and inf', () => {
    expect(esp('Serial.println(isinf(-INFINITY)); Serial.println(isfinite(NAN)); Serial.println(isfinite(INFINITY)); Serial.println(isfinite(-INFINITY)); Serial.println(isinf(NAN));')).toEqual(['1', '0', '0', '0', '0']);
  });
  it('Serial prints inf for -inf and ovf beyond 4294967040', () => {
    expect(esp('Serial.println(-INFINITY); float big = 5000000000.0; Serial.println(big); float nb = -5000000000.0; Serial.println(nb); float ok = 4294967040.0; Serial.println(ok);')).toEqual(['inf', 'ovf', 'ovf', '4294967040.00']);
  });
  it('printf rounds ties to even on the exact binary value like C', () => {
    expect(esp('Serial.printf("%.1f %.1f %.2f %.0f %.0f %.1f %.3f\n", 2.25, 2.35, 0.125, 2.5, 3.5, -0.04, 1.0005);')).toEqual(['2.2 2.4 0.12 2 4 -0.0 1.000']);
  });
  it('Serial prints lowercase nan and inf (both signs print inf)', () => {
    expect(esp('Serial.println(NAN); Serial.println(INFINITY); Serial.println(-INFINITY); float z = 0.0; Serial.println(z / z);')).toEqual(['nan', 'inf', 'inf', 'nan']);
  });
  it('printf prints nan / inf like C, upper case for %F', () => {
    expect(esp('Serial.printf("%f %.2f %e %g|%F|%5.1f|%f\\n", NAN, INFINITY, NAN, INFINITY, NAN, NAN, -INFINITY);')).toEqual(['nan inf nan inf|NAN|  nan|-inf']);
  });
  it('Uno prints nan/inf too', () => {
    expect(run('arduino-uno', 'Serial.println(NAN); Serial.println(isnan(NAN));')).toEqual(['nan', '1']);
  });
});
