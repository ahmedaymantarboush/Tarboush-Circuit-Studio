// A char stored in a non-char destination is its number, not the character (QA regression on libc3).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

function project(code: string): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Char check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [],
  };
}
function exec(globals: string, body: string) {
  const e = new SimulationEngine(project(`${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){ delay(1000); }`));
  for (let i = 0; i < 3; i++) e.step(20);
  return (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean);
}

describe('char to number destinations', () => {
  it('declarations: int, byte, long', () => {
    expect(exec('', "char c=65; int i=c; byte b=c; long l=c; Serial.println(i); Serial.println(b); Serial.println(l); Serial.println(c);")).toEqual(['65', '65', '65', 'A']);
  });
  it('assignment to an int variable', () => {
    expect(exec('', "char c=66; int i=0; i=c; Serial.println(i);")).toEqual(['66']);
  });
  it('array element', () => {
    expect(exec('', "char c=67; int a[2]={0,0}; a[0]=c; Serial.println(a[0]);")).toEqual(['67']);
  });
  it('array initialiser', () => {
    expect(exec('', "char c=68; int a[2]={c,1}; Serial.println(a[0]);")).toEqual(['68']);
  });
  it('int parameter, char parameter', () => {
    expect(exec('int f(int x){ return x; } char g(char x){ return x; }', "char c=69; Serial.println(f(c)); Serial.println(g(c));")).toEqual(['69', 'E']);
  });
  it('char return type and int return type', () => {
    expect(exec('char nx(char c){ return c+1; } int code(char c){ return c; }', "Serial.println(nx('a')); Serial.println(code('a'));")).toEqual(['b', '97']);
  });
  it('for loop char variable', () => {
    expect(exec('', "for(char c=97;c<100;c++) Serial.print(c); Serial.println();")).toEqual(['abc']);
  });
  it('HEX of a char', () => {
    expect(exec('', "char c=65; Serial.println(c, HEX);")).toEqual(['41']);
  });
});
