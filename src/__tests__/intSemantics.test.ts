// Integer semantics of core Arduino calls: map() on ints and int array elements divide as C does.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

export function exec(globals: string, body: string) {
  const code = `${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){ delay(1000); }`;
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Int check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  return (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean);
}

describe('map()', () => {
  it('integer arguments use integer arithmetic', () => {
    expect(exec('', 'Serial.println(map(512,0,1023,0,255)); Serial.println(map(-5,0,10,0,3)); int a=512; Serial.println(map(a,0,1023,0,255));')).toEqual(['127', '-1', '127']);
  });
  it('a float argument keeps the fractional result', () => {
    expect(exec('', 'Serial.println(map(1.5,0,3,0,10));')).toEqual(['5']);
    expect(exec('', 'float x=1.0; Serial.println(map(x,0,3,0,10));')).toEqual(['3.33']);
  });
});
describe('int array elements', () => {
  it('divide as integers', () => {
    expect(exec('int a[2]={7,2}; float f[2]={7,2};', 'Serial.println(a[0]/a[1]); Serial.println(f[0]/f[1]);')).toEqual(['3', '3.50']);
  });
});
