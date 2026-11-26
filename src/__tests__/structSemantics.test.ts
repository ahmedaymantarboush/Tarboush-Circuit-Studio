// User structs: value copy, arrays of structs, int members, and loud notices for what the simulator cannot do.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function ino(globals: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Struct check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  return { out: (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean), notices: e.getProtocolEvents().filter((x: any) => x.bus === 'Sim').map((x: any) => x.summary as string) };
}
const G = 'struct P { int x; int y; int arr[2]; }; struct Q { int a; int b; }; struct E { int k; int v; }; const E tbl[] = { {1,10}, {2,20} };';

describe('struct value copy', () => {
  it('init and assignment copy: changing the copy leaves the original', () => {
    expect(ino(G, 'P a={1,2}; P b=a; b.x=9; Serial.println(a.x); Serial.println(b.x); P c; c=a; c.y=70; Serial.println(a.y);').out).toEqual(['1', '9', '2']);
  });
  it('array members are copied too', () => {
    expect(ino(G, 'P a; a.arr[0]=1; P b=a; b.arr[0]=5; Serial.println(a.arr[0]); Serial.println(b.arr[0]);').out).toEqual(['1', '5']);
  });
  it('by-value parameters and returned structs are copies', () => {
    const r = ino(G + ' int sum(P p){ p.x=100; return p.x+p.y; } P make(P p){ return p; }', 'P a={1,2}; Serial.println(sum(a)); Serial.println(a.x); P m=make(a); m.x=8; Serial.println(a.x);');
    expect(r.out).toEqual(['102', '1', '1']);
    expect(r.notices).toEqual([]);
  });
});
describe('arrays of structs and tables', () => {
  it('P a[2] elements are independent and zeroed', () => {
    expect(ino(G, 'P a[2]; a[0].x=3; a[1].x=4; Serial.println(a[0].x+a[1].x); Serial.println(a[0].y);').out).toEqual(['7', '0']);
  });
  it('{{1,2},{3,4}} initialiser and a const table without a size', () => {
    expect(ino(G, 'P t[2]={{1,2},{3,4}}; Serial.println(t[1].y); Serial.println(tbl[1].v); Serial.println(tbl[0].k);').out).toEqual(['4', '20', '1']);
  });
});
describe('int members', () => {
  it('divide as integers', () => {
    expect(ino(G + ' struct F { float a; float b; };', 'Q q={7,2}; Serial.println(q.a/q.b); F f={7,2}; Serial.println(f.a/f.b);').out).toEqual(['3', '3.50']);
  });
});
describe('loud where the simulator cannot follow', () => {
  const notes = (g: string, b: string) => ino(g, b).notices.join(' | ');
  it('pointer to struct (declaration)', () => expect(notes(G, 'P a={1,2}; P* p=&a; Serial.println(a.x);')).toMatch(/pointer to a struct is not/));
  it('pointer access (->) on its own', () => expect(notes(G, 'P a={1,2}; P* p=&a; p->x=5;')).toMatch(/does not follow the pointer/));
  it('union', () => expect(notes('union U { int i; float f; };', 'U u;')).toMatch(/union is not supported/));
  it('bit-field', () => expect(notes('struct B { int f : 3; };', 'B b;')).toMatch(/bit-field/));
  it('sizeof(struct) is answered now (see structSizeof.test.ts), with no notice', () => { const r = ino(G, 'Serial.println(sizeof(P));'); expect(r).toEqual({ out: ['16'], notices: [] }); });
  it('struct reference parameter is modelled (no notice; the write is tested in refParams.test.ts)', () => expect(notes(G + ' void bump(P& p){ p.x=50; }', 'P a={1,2}; bump(a);')).toBe(''));
  it('struct pointer parameter is loud', () => expect(notes(G + ' void bump(P* p){ p->x=50; }', 'P a={1,2}; bump(&a);')).toMatch(/by pointer/));
});
