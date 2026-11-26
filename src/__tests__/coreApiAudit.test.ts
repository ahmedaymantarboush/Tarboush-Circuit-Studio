// Arduino core behaviour that used to be silently wrong: integer division, int truncation, pulseIn and sensors with nothing wired.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

function project(code: string, components: TcsProject['components'] = []): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Core audit', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires: [],
  };
}
const exec = (globals: string, body: string, components: TcsProject['components'] = []) => {
  const e = new SimulationEngine(project(`${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){ delay(1000); }`, components));
  for (let i = 0; i < 4; i++) e.step(20);
  return (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean);
};

describe('integer division follows C', () => {
  it('int / int truncates, float stays float', () => {
    const out = exec('', 'Serial.println(7 / 2); Serial.println(-7 / 2); Serial.println(7 / 2.0); Serial.println(7.0 / 2); int a = 7, b = 2; Serial.println(a / b); float f = 7; Serial.println(f / 2); Serial.println(7 % 2);');
    expect(out.slice(0, 7)).toEqual(['3', '-3', '3.50', '3.50', '3', '3.50', '1']);
  });
  it('an int variable truncates what is stored in it', () => {
    const out = exec('int g = 9.9;', 'int x = 7 / 2.0; Serial.println(x); x = 10.7; Serial.println(x); x = 9; x /= 2; Serial.println(x); Serial.println(g); float y = 7 / 2.0; Serial.println(y);');
    expect(out.slice(0, 5)).toEqual(['3', '10', '4', '9', '3.50']);
  });
  it('an average of ints is an int division', () => {
    const out = exec('', 'int sum = 17, n = 4; int avg = sum / n; Serial.println(avg); Serial.println(sum / n * n);');
    expect(out.slice(0, 2)).toEqual(['4', '16']);
  });
  it('division with unknown operand types stays float (function parameters are untyped)', () => {
    const out = exec('float half(float v){ return v / 2; }', 'Serial.println(half(7));');
    expect(out[0]).toBe('3.50');
  });
});

describe('sensors with nothing wired', () => {
  it('pulseIn times out with no echo source instead of inventing a distance', () => {
    expect(exec('', 'Serial.println(pulseIn(4, HIGH, 30000));')[0]).toBe('0');
  });
  it('pulseIn gives the echo width with an HC-SR04 wired, and honours the timeout', () => {
    const hc = [{ id: 'u', kind: 'hcsr04', x: 0, y: 0, props: { distanceCm: 10 } }];
    const out = exec('', 'Serial.println(pulseIn(4, HIGH, 30000)); Serial.println(pulseIn(4, HIGH, 100));', hc as any);
    expect(out.slice(0, 2)).toEqual(['580', '0']);
  });
});
