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
  it('float arguments are truncated to long first, like the Arduino core', () => {
    expect(exec('', 'Serial.println(map(2.5,0,5,0,10)); float x=1.9; Serial.println(map(x,0,3,0,10));')).toEqual(['4', '3']);
  });
});
describe('2D arrays', () => {
  it('int elements divide as integers, float elements do not', () => {
    expect(exec('int a[2][2]={{7,2},{9,2}}; float f[2][2]={{7,2},{9,2}};', 'Serial.println(a[1][0]/a[1][1]); Serial.println(f[0][0]/f[0][1]);')).toEqual(['4', '3.50']);
  });
  it('an uninitialised 2D array can be written and read back', () => {
    expect(exec('', 'int b[2][3]; b[1][2]=9; b[0][1]=2; Serial.println(b[1][2]); Serial.println(b[1][2]/b[0][1]); Serial.println(b[0][0]);')).toEqual(['9', '4', '0']);
  });
});
describe('int array elements', () => {
  it('divide as integers', () => {
    expect(exec('int a[2]={7,2}; float f[2]={7,2};', 'Serial.println(a[0]/a[1]); Serial.println(f[0]/f[1]);')).toEqual(['3', '3.50']);
  });
});
