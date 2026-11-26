// isnan/isinf, NAN/INFINITY, float divide by zero, and lowercase nan/inf printing (Arduino Print and ESP-IDF printf).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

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
  it('integer divide by zero stays 0 (undefined in C)', () => {
    expect(esp('int a = 5; int b = 0; Serial.println(a / b);')).toEqual(['0']);
  });
  it('Serial prints lowercase nan / inf / -inf', () => {
    expect(esp('Serial.println(NAN); Serial.println(INFINITY); Serial.println(-INFINITY); float z = 0.0; Serial.println(z / z);')).toEqual(['nan', 'inf', '-inf', 'nan']);
  });
  it('printf prints nan / inf like C, upper case for %F', () => {
    expect(esp('Serial.printf("%f %.2f %e %g|%F|%5.1f|%f\\n", NAN, INFINITY, NAN, INFINITY, NAN, NAN, -INFINITY);')).toEqual(['nan inf nan inf|NAN|  nan|-inf']);
  });
  it('Uno prints nan/inf too', () => {
    expect(run('arduino-uno', 'Serial.println(NAN); Serial.println(isnan(NAN));')).toEqual(['nan', '1']);
  });
});
