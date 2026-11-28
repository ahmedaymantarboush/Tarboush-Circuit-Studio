// C++ reference parameters: T& writes reach the caller's variable (copy-in, copy-out when the body changed it).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(globals: string, body: string, board = 'arduino-uno') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Ref check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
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
  it('a reference to a computed element is modelled', () => {
    expect(run('', 'int v[3] = {1,2,3}; int k = 0; int &e = v[k + 1]; e = 20; Serial.println(v[1]);').out).toEqual(['20']);
  });
  it('a reference to something that is not a variable is loud (not silently a copy)', () => {
    const r = run('', 'int v[3] = {1,2,3}; int &e = v[1] + 0; e = 20; Serial.println(v[1]);');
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
    const r = run('int g = 1; void f(int &x){ g = 5; }', 'f(g); Serial.println(g);');
    expect(r).toEqual({ out: ['5'], notices: [] });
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

describe('reference parameters are the caller storage slot', () => {
  it('the same variable passed to two reference parameters', () => {
    const r = run('void f(int &a, int &b){ a = 1; b = b + 1; }', 'int x = 0; f(x, x); Serial.println(x);');
    expect(r).toEqual({ out: ['2'], notices: [] }); // one slot: a = 1 is seen by b
  });
  it('two different variables are silent', () => {
    expect(run('void f(int &a, int &b){ a = 1; b = 2; }', 'int x = 0, y = 0; f(x, y); Serial.println(x + y);')).toEqual({ out: ['3'], notices: [] });
  });
  it('a global passed by reference and read directly in the body sees the write', () => {
    expect(run('int g = 1; void f(int &x){ x = 2; Serial.println(g); }', 'f(g);')).toEqual({ out: ['2'], notices: [] });
  });
  it('a global passed by reference and not otherwise used is silent', () => {
    expect(run('int g = 1; void f(int &x){ x = 2; }', 'f(g); Serial.println(g);')).toEqual({ out: ['2'], notices: [] });
  });
  it('a local of the same name as a global used in the body is silent', () => {
    expect(run('int g = 1; void f(int &x){ x = 2; }', 'int g2 = 0; f(g2); Serial.println(g2);')).toEqual({ out: ['2'], notices: [] });
  });
});

describe('reference aliasing, local shadowing a global', () => {
  it('a local named like a global is not the global', () => {
    expect(run('int x = 1; void f(int &x){ x = 2; }', 'int x = 0; f(x); Serial.println(x);')).toEqual({ out: ['2'], notices: [] });
  });
});

describe('range-based for', () => {
  it('reads every element', () => {
    expect(run('', 'int v[3]={1,2,3}; int s=0; for (int x : v) s += x; Serial.println(s);').out).toEqual(['6']);
  });
  it('auto& writes the array', () => {
    expect(run('', 'int v[3]={1,2,3}; for (auto &x : v) x *= 2; Serial.println(v[0]); Serial.println(v[1]); Serial.println(v[2]);').out).toEqual(['2', '4', '6']);
  });
  it('int& writes the array, by-value copy does not', () => {
    expect(run('', 'int v[2]={1,2}; int w[2]={1,2}; for (int &x : v) x = 9; for (int x : w) x = 9; Serial.println(v[1]); Serial.println(w[1]);').out).toEqual(['9', '2']);
  });
  it('char array prints as chars', () => {
    expect(run('', 'char c[3]={\'a\',\'b\',\'c\'}; for (char x : c) Serial.print(x); Serial.println();').out).toEqual(['abc']);
  });
  it('float array', () => {
    expect(run('', 'float f[2]={1.5,2.5}; float s=0; for (float x : f) s += x; Serial.println(s);').out).toEqual(['4.00']);
  });
  it('uint8_t array on ESP32 (element count follows the element size)', () => {
    expect(run('', 'uint8_t b[4]={1,2,3,4}; int s=0; for (uint8_t x : b) s += x; Serial.println(s);', 'esp32-s3').out).toEqual(['10']);
  });
  it('break and continue work', () => {
    expect(run('', 'int v[5]={1,2,3,4,5}; int s=0; for (int x : v) { if (x == 2) continue; if (x == 5) break; s += x; } Serial.println(s);').out).toEqual(['8']);
  });
  it('two loops over the same array', () => {
    expect(run('', 'int v[2]={1,2}; int s=0; for (int x : v) s += x; for (int x : v) s += x * 10; Serial.println(s);').out).toEqual(['33']);
  });
  it('a global array', () => {
    expect(run('int g[3]={4,5,6};', 'int s=0; for (auto x : g) s += x; Serial.println(s);').out).toEqual(['15']);
  });
  it('a range over something that is not a plain array is loud', () => {
    expect(run('', 'for (int x : {1,2,3}) Serial.println(x);').notices.join('|')).toMatch(/Could not parse/);
  });
  it('no notice for the supported shape', () => {
    expect(run('', 'int v[2]={1,2}; for (const int &x : v) Serial.println(x);')).toEqual({ out: ['1', '2'], notices: [] });
  });
});

describe('range-based for, typing and scope', () => {
  it('the loop variable takes its own type (int truncates a float element)', () => {
    expect(run('', 'float f[2]={1.5,2.5}; int s=0; for (int x : f) s += x; Serial.println(s);').out).toEqual(['3']);
  });
  it('the loop variable takes its own width (uint8_t wraps)', () => {
    expect(run('', 'int v[2]={300,5}; int s=0; for (uint8_t x : v) s += x; Serial.println(s);').out).toEqual(['49']);
  });
  it('a reference loop variable does not leak past the loop', () => {
    expect(run('int x = 3;', 'int v[2]={1,2}; for (int &x : v) x = 0; x = 8; Serial.println(x); Serial.println(v[0]);').out).toEqual(['8', '0']);
  });
  it('a value loop variable shadows an earlier alias of the same name', () => {
    expect(run('', 'int a = 1; int &x = a; int v[2]={5,6}; int s=0; for (int x : v) s += x; Serial.println(s);').out).toEqual(['11']);
  });
  it('a range over a call result is loud and the loop does not run', () => {
    const r = run('int g(){ return 3; }', 'for (int x : g()) Serial.println(x);');
    expect(r.notices.join('|')).toMatch(/range-based for over something other/);
    expect(r.out).toEqual([]);
  });
});

describe('QA round: references bind once, side effects, callees', () => {
  it('f(a[i++]): the subscript is evaluated once for the argument and the write-back is dropped loudly', () => {
    const r = run('void inc(int &x){ x += 10; }', 'int a[3] = {1,2,3}; int i = 0; inc(a[i++]); Serial.println(i); Serial.println(a[0]); Serial.println(a[1]);');
    expect(r.out[0]).toBe('1');
    expect(r.notices.join('|')).toMatch(/subscript has side effects/);
  });
  it('a subscript changed by the body does not move the reference (global i)', () => {
    expect(run('int i = 0; void f(int &x){ i = 2; x = 9; }', 'int a[3] = {1,2,3}; f(a[i]); Serial.println(a[0]); Serial.println(a[2]);').out).toEqual(['9', '3']);
  });
  it('a pure computed subscript in an argument is silent', () => {
    expect(run('void f(int &x){ x = 9; }', 'int a[3] = {1,2,3}; int k = 0; f(a[k + 1]); Serial.println(a[1]);')).toEqual({ out: ['9'], notices: [] });
  });
  it('a member of an indexed element: subscript fixed at the call', () => {
    expect(run('struct P { int x; int y; }; int i = 0; void f(int &v){ i = 1; v = 7; }', 'P p[2]; p[0].x = 1; p[1].x = 2; f(p[i].x); Serial.println(p[0].x); Serial.println(p[1].x);').out).toEqual(['7', '2']);
  });
  it('a global passed by reference and read by a callee sees the write', () => {
    expect(run('int g = 1; void h(){ Serial.println(g); } void f(int &x){ x = 2; h(); }', 'f(g);')).toEqual({ out: ['2'], notices: [] });
  });
  it('a callee two levels down sees the write too', () => {
    expect(run('int g = 1; void h2(){ Serial.println(g); } void h(){ h2(); } void f(int &x){ x = 2; h(); }', 'f(g);')).toEqual({ out: ['2'], notices: [] });
  });
  it('mutually recursive callees terminate', () => {
    expect(run('int g = 1; void a(int n); void b(int n){ if (n > 0) a(n - 1); } void a(int n){ if (n > 0) b(n - 1); } void f(int &x){ x = 2; a(3); }', 'f(g); Serial.println(g);').out).toEqual(['2']);
  });
  it('a callee that does not touch the global is silent', () => {
    expect(run('int g = 1; int q = 5; void h(){ q++; } void f(int &x){ x = 2; h(); }', 'f(g); Serial.println(g);')).toEqual({ out: ['2'], notices: [] });
  });
  it('alias subscript is fixed at creation: int &r = a[i]; i = 2; r = 9 writes a[1]', () => {
    expect(run('', 'int a[3] = {1,2,3}; int i = 1; int &r = a[i]; i = 2; r = 9; Serial.println(a[1]); Serial.println(a[2]);').out).toEqual(['9', '3']);
  });
  it('alias with two subscripts (2D) is fixed at creation', () => {
    expect(run('', 'int m[2][2] = {{1,2},{3,4}}; int y = 1; int x = 1; int &c = m[y][x]; y = 0; x = 0; c = 9; Serial.println(m[1][1]); Serial.println(m[0][0]);').out).toEqual(['9', '1']);
  });
  it('alias created in a loop follows each iteration', () => {
    expect(run('', 'int a[3] = {1,2,3}; for (int i = 0; i < 3; i++) { int &r = a[i]; r = r * 10; } Serial.println(a[0]); Serial.println(a[2]);').out).toEqual(['10', '30']);
  });
  it('alias with a literal subscript needs no hidden variable and a following declaration still works', () => {
    expect(run('', 'int a[3] = {1,2,3}; int &r = a[2]; r = 5; int z = 4; Serial.println(a[2] + z);').out).toEqual(['9']);
  });
});

describe('QA round: more binding cases', () => {
  it('alias to a member of an indexed struct is fixed at creation', () => {
    expect(run('struct P { int x; int y; };', 'P p[2]; p[0].x = 1; p[1].x = 2; int i = 1; int &r = p[i].x; i = 0; r = 9; Serial.println(p[1].x); Serial.println(p[0].x);').out).toEqual(['9', '1']);
  });
  it('a side effect in an outer subscript of a 2D argument is loud and does not crash', () => {
    const r = run('void f(int &x){ x = 9; }', 'int m[2][2] = {{1,2},{3,4}}; int i = 0; f(m[i++][0]); Serial.println(i);');
    expect(r.out).toEqual(['1']);
    expect(r.notices.join('|')).toMatch(/subscript has side effects/);
  });
  it('a compound assignment in a subscript is loud too', () => {
    const r = run('void f(int &x){ x = 9; }', 'int a[3] = {1,2,3}; int i = 0; f(a[i += 1]); Serial.println(i);');
    expect(r.notices.join('|')).toMatch(/subscript has side effects/);
  });
  it('a pre-decrement in a subscript is loud', () => {
    const r = run('void f(int &x){ x = 9; }', 'int a[3] = {1,2,3}; int i = 2; f(a[--i]); Serial.println(i);');
    expect(r.out).toEqual(['1']);
    expect(r.notices.join('|')).toMatch(/subscript has side effects/);
  });
  it('a call in a subscript is loud', () => {
    const r = run('int one(){ return 1; } void f(int &x){ x = 9; }', 'int a[3] = {1,2,3}; f(a[one()]); Serial.println(a[1]);');
    expect(r.notices.join('|')).toMatch(/subscript has side effects/);
  });
});

describe('a global reached through an element or member is aliased as well', () => {
  const G = 'struct P { int x; int y; };\nP gp; int arr[3] = {1,2,3};\n';
  it('a global array element passed by reference and the array used in the body', () => {
    expect(run(G + 'void f(int &x){ x = 2; Serial.println(arr[0]); arr[0] = 5; Serial.println(x); }', 'f(arr[0]);')).toEqual({ out: ['2', '5'], notices: [] });
  });
  it('a global struct member', () => {
    expect(run(G + 'void f(int &x){ x = 2; Serial.println(gp.x); gp.x = 6; Serial.println(x); }', 'f(gp.x);')).toEqual({ out: ['2', '6'], notices: [] });
  });
  it('an element of an element (2D) and a member of an element', () => {
    expect(run('int m[2][2]; void f(int &x){ x = 2; Serial.println(m[1][0]); }', 'f(m[1][0]);')).toEqual({ out: ['2'], notices: [] });
    expect(run('struct P { int x; }; P ps[2];\nvoid f(int &x){ x = 2; Serial.println(ps[1].x); }', 'f(ps[1].x);')).toEqual({ out: ['2'], notices: [] });
  });
  it('a callee reading the array element sees the write', () => {
    expect(run(G + 'void h(){ Serial.println(arr[0]); } void f(int &x){ x = 2; h(); }', 'f(arr[0]);')).toEqual({ out: ['2'], notices: [] });
  });
  it('silent when the body does not name the root, and for a local array', () => {
    expect(run(G + 'void f(int &x){ x = 2; }', 'f(arr[0]); Serial.println(arr[0]);')).toEqual({ out: ['2'], notices: [] });
    expect(run('void f(int &x){ x = 2; Serial.println(7); }', 'int l[2] = {1,2}; f(l[0]); Serial.println(l[0]);').notices).toEqual([]);
  });
});

describe('reference parameters alias one storage slot (known gaps closed)', () => {
  it('f(a, &a): the pointer and the reference are the same variable (local and global)', () => {
    const f = 'void f(int &x, int *p){ x = 5; Serial.println(*p); *p = 7; Serial.println(x); }';
    expect(run(f, 'int a = 1; f(a, &a); Serial.println(a);')).toEqual({ out: ['5', '7', '7'], notices: [] });
    expect(run('int g = 1; ' + f, 'f(g, &g); Serial.println(g);')).toEqual({ out: ['5', '7', '7'], notices: [] });
  });
  it('two references to one element through different subscripts', () => {
    const f = 'void f(int &x, int &y){ x = 3; Serial.println(y); y = 8; Serial.println(x); }';
    expect(run(f, 'int v[3] = {0,0,0}; int i = 1, j = 1; f(v[i], v[j]); Serial.println(v[1]);')).toEqual({ out: ['3', '8', '8'], notices: [] });
    expect(run(f, 'int v[3] = {0,0,0}; int i = 0, j = 2; f(v[i], v[j]); Serial.println(v[0]); Serial.println(v[2]);')).toEqual({ out: ['0', '3', '3', '8'], notices: [] });
    expect(run(f, 'int v[3] = {0,0,0}; f(v[1], v[0 + 1]); Serial.println(v[1]);')).toEqual({ out: ['3', '8', '8'], notices: [] });
  });
  it('the subscript is still fixed at the call when the body changes the index', () => {
    expect(run('int i = 0; void f(int &x){ i = 2; x = 4; Serial.println(x); }', 'int v[3] = {0,0,0}; f(v[i]); Serial.println(v[0]); Serial.println(v[2]);')).toEqual({ out: ['4', '4', '0'], notices: [] });
  });
  it('a whole struct assigned through a reference parameter reaches the caller', () => {
    expect(run('struct P { int x; int y; };\nvoid f(P &p){ P q; q.x = 4; q.y = 5; p = q; }', 'P a; a.x = 1; a.y = 2; f(a); Serial.println(a.x); Serial.println(a.y);')).toEqual({ out: ['4', '5'], notices: [] });
  });
  it('a reference parameter left to its default binds the default variable', () => {
    expect(run('int d = 0; void f(int a, int &x = d){ x = a; Serial.println(x); }', 'f(4); Serial.println(d);').out).toEqual(['4', '4']);
  });
});

describe('reference to a pointer element is a slot fixed at the call', () => {
  it('p++ in the callee does not move the bound element (p[0] stays a[0])', () => {
    expect(run('int a[2] = {1, 2}; int *p = a; void f(int &x){ p++; x = 9; }', 'f(p[0]); Serial.println(a[0]); Serial.println(a[1]);').out).toEqual(['9', '2']);
  });
  it('p = other pointer in the callee does not move the bound element', () => {
    expect(run('int a[2] = {1, 2}; int b[2] = {5, 6}; int *p = a; void f(int &x){ p = b; x = 9; }', 'f(p[1]); Serial.println(a[1]); Serial.println(b[1]);').out).toEqual(['9', '6']);
  });
  it('a read after p moves still sees the original element', () => {
    expect(run('int a[2] = {1, 2}; int *p = a; void f(int &x){ x = 7; p++; Serial.println(x); }', 'f(p[0]);').out).toEqual(['7']);
  });
  it('p += 1 arithmetic on a local pointer during the callee', () => {
    expect(run('int a[3] = {1, 2, 3}; int *p = a; void f(int &x){ p += 2; x += 10; }', 'f(p[1]); Serial.println(a[1]); Serial.println(a[2]);').out).toEqual(['12', '3']);
  });
  it('a plain array element is unchanged: a[i] with i changed in the callee', () => {
    expect(run('int a[2] = {1, 2}; int i = 0; void f(int &x){ i = 1; x = 9; }', 'f(a[i]); Serial.println(a[0]); Serial.println(a[1]);').out).toEqual(['9', '2']);
  });
});

describe('a defaulted reference binds its default in the global scope', () => {
  it('int &x = d called from a scope with a local d writes the global d', () => {
    expect(run('int d = 100; void f(int &x = d){ Serial.println(x); x = x + 1; }', 'int d = 5; f(); Serial.println(d);').out).toEqual(['100', '5']);
  });
  it('the global d is the one that changed (read back from a function with no local d)', () => {
    expect(run('int d = 100; void f(int &x = d){ x = x + 1; } void show(){ Serial.println(d); }', 'int d = 5; f(); f(); show(); Serial.println(d);').out).toEqual(['102', '5']);
  });
});

describe('reference bound through an offset pointer', () => {
  it('p = a + 1: f(p[0]) writes a[1], and p++ in the callee does not move it', () => {
    expect(run('int a[3] = {1, 2, 3}; int *p = a + 1; void f(int &x){ p++; x = 9; }', 'f(p[0]); Serial.println(a[0]); Serial.println(a[1]); Serial.println(a[2]);').out).toEqual(['1', '9', '3']);
  });
  it('p = &a[1]: f(p[1]) writes a[2]', () => {
    expect(run('int a[3] = {1, 2, 3}; int *p = &a[1]; void f(int &x){ p = a; x = 7; }', 'f(p[1]); Serial.println(a[0]); Serial.println(a[2]);').out).toEqual(['1', '7']);
  });
  it('an offset pointer, read after the pointer moved', () => {
    expect(run('int a[3] = {1, 2, 3}; int *p = a + 2; void f(int &x){ p--; Serial.println(x); x = 5; }', 'f(p[0]); Serial.println(a[2]); Serial.println(a[1]);').out).toEqual(['3', '5', '2']);
  });
});
