// C++ reference parameters: T& writes reach the caller's variable (copy-in, copy-out when the body changed it).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(globals: string, body: string, board = 'arduino-uno') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Ref check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}

describe('reference parameters', () => {
  it('int& write reaches the caller', () => {
    expect(run('void f(int &x){ x = 5; }', 'int a = 1; f(a); Serial.println(a);').out).toEqual(['5']);
  });
  it('int & with the ampersand glued to the type', () => {
    expect(run('void f(int& x){ x += 7; }', 'int a = 1; f(a); Serial.println(a);').out).toEqual(['8']);
  });
  it('swap(int&, int&)', () => {
    expect(run('void sw(int &a, int &b){ int t = a; a = b; b = t; }', 'int p = 1, q = 2; sw(p, q); Serial.println(p); Serial.println(q);').out).toEqual(['2', '1']);
  });
  it('float& keeps float', () => {
    expect(run('void f(float &x){ x = x / 4; }', 'float a = 1; f(a); Serial.println(a);').out).toEqual(['0.25']);
  });
  it('String& append', () => {
    expect(run('void f(String &s){ s += "!"; }', 'String a = "hi"; f(a); Serial.println(a);').out).toEqual(['hi!']);
  });
  it('String& character write', () => {
    expect(run('void f(String &s){ s[0] = \'Z\'; }', 'String a = "hi"; f(a); Serial.println(a);').out).toEqual(['Zi']);
  });
  it('reference to a global variable', () => {
    expect(run('int g = 3; void f(int &x){ x = x * 2; }', 'f(g); Serial.println(g);').out).toEqual(['6']);
  });
  it('reference to an array element', () => {
    expect(run('void f(int &x){ x = 9; }', 'int v[3] = {1,2,3}; f(v[1]); Serial.println(v[0]); Serial.println(v[1]); Serial.println(v[2]);').out).toEqual(['1', '9', '3']);
  });
  it('reference to a struct member', () => {
    expect(run('struct P { int x; int y; };\nvoid f(int &x){ x = 4; }', 'P p; p.x = 1; p.y = 2; f(p.y); Serial.println(p.x); Serial.println(p.y);').out).toEqual(['1', '4']);
  });
  it('struct by reference shares the object', () => {
    expect(run('struct P { int x; int y; };\nvoid f(P &p){ p.x = 8; }', 'P p; p.x = 1; p.y = 2; f(p); Serial.println(p.x);').out).toEqual(['8']);
  });
  it('write before an early return still copies out', () => {
    expect(run('int f(int &x){ x = 5; return 1; x = 6; }', 'int a = 0; int r = f(a); Serial.println(a); Serial.println(r);').out).toEqual(['5', '1']);
  });
  it('reference int stays an int (truncates 7.9)', () => {
    expect(run('void f(int &x){ x = 7.9; }', 'int a = 0; f(a); Serial.println(a);').out).toEqual(['7']);
  });
  it('const T& is a plain read and does not write back or retype', () => {
    expect(run('float h(const float &x){ return x / 2; }', 'int a = 3; Serial.println(h(a)); Serial.println(a);').out).toEqual(['1.50', '3']);
  });
  it('by-value parameter is still a copy', () => {
    expect(run('void f(int x){ x = 5; }', 'int a = 1; f(a); Serial.println(a);').out).toEqual(['1']);
  });
  it('ESP32 as well', () => {
    expect(run('void f(int &x){ x = 5; }', 'int a = 1; f(a); Serial.println(a);', 'esp32-s3').out).toEqual(['5']);
  });
  it('mixed ref and value params', () => {
    expect(run('void f(int a, int &b){ b = a + b; a = 0; }', 'int x = 2, y = 3; f(x, y); Serial.println(x); Serial.println(y);').out).toEqual(['2', '5']);
  });
});

describe('local references', () => {
  it('int &r = x; r = 5', () => {
    expect(run('', 'int a = 1; int &r = a; r = 5; Serial.println(a); Serial.println(r);').out).toEqual(['5', '5']);
  });
  it('reads follow the target', () => {
    expect(run('', 'int a = 1; int &r = a; a = 7; Serial.println(r);').out).toEqual(['7']);
  });
  it('r++ and compound assignment', () => {
    expect(run('', 'int a = 1; int &r = a; r++; r += 10; Serial.println(a);').out).toEqual(['12']);
  });
  it('String &r = a; r[0] = Z', () => {
    expect(run('', 'String a = "hi"; String &r = a; r[0] = \'Z\'; Serial.println(a);').out).toEqual(['Zi']);
  });
  it('String &r = a; r += x', () => {
    expect(run('', 'String a = "hi"; String &r = a; r += "!"; Serial.println(a);').out).toEqual(['hi!']);
  });
  it('reference to an array element', () => {
    expect(run('', 'int v[3] = {1,2,3}; int &e = v[1]; e = 20; Serial.println(v[1]);').out).toEqual(['20']);
  });
  it('reference to a struct member', () => {
    expect(run('struct P { int x; int y; };', 'P p; p.x = 1; p.y = 2; int &r = p.y; r = 9; Serial.println(p.y);').out).toEqual(['9']);
  });
  it('alias ends with its block; a later variable of the same name is its own', () => {
    expect(run('', 'int a = 1; { int &r = a; r = 4; } int r = 8; Serial.println(a); Serial.println(r);').out).toEqual(['4', '8']);
  });
  it('a reference to a computed element is loud (not silently a copy)', () => {
    const r = run('', 'int v[3] = {1,2,3}; int k = 0; int &e = v[k + 1]; e = 20; Serial.println(v[1]);');
    expect(r.notices.join('|')).toMatch(/reference "e"/);
  });
  it('a const reference to a temporary is fine and silent', () => {
    expect(run('int f(){ return 3; }', 'const int &r = f(); Serial.println(r);')).toEqual({ out: ['3'], notices: [] });
  });
  it('no notice for the supported shapes', () => {
    expect(run('void f(int &x){ x = 1; }', 'int a = 0; int &r = a; f(r); Serial.println(a);')).toEqual({ out: ['1'], notices: [] });
  });
});

describe('reference edge cases', () => {
  it('a ref parameter the body did not change does not overwrite a global the body changed', () => {
    expect(run('int g = 1; void f(int &x){ g = 5; }', 'f(g); Serial.println(g);').out).toEqual(['5']);
  });
  it('an alias ends with its block', () => {
    expect(run('', 'int a = 1; int r = 3; { int &r = a; r = 4; } r = 5; Serial.println(a); Serial.println(r);').out).toEqual(['4', '5']);
  });
  it('an inner variable of the alias name shadows the alias', () => {
    expect(run('', 'int a = 1; int &r = a; { int r = 8; r = 9; } Serial.println(a);').out).toEqual(['1']);
  });
  it('a parameter named like an earlier global alias is its own variable', () => {
    expect(run('int g = 1; int &r = g; void f(int r){ r = 5; }', 'f(2); Serial.println(g);').out).toEqual(['1']);
  });
});

describe('String character write masks to a byte', () => {
  it('a value above 255 is truncated to its low byte (AVR and ESP32)', () => {
    for (const b of ['arduino-uno', 'esp32-s3']) {
      expect(run('', 'String a = "abc"; a[1] = 456; Serial.println((int)(uint8_t)a[1]); Serial.println(a.length());', b).out).toEqual(['200', '3']);
    }
  });
  it('a char above 127 keeps its byte', () => {
    expect(run('', 'String a = "abc"; a[0] = (char)200; Serial.println((int)(uint8_t)a[0]);').out).toEqual(['200']);
  });
});
