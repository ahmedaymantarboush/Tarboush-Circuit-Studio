// A sketch must never go quiet: nested designated initialisers parse, and any parse guess or internal stop is a Sim notice.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(code: string, mode = 'cpp') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Stop check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: mode, serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: code }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  return { out: (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean), notices: e.getProtocolEvents().filter((x: any) => x.bus === 'Sim').map((x: any) => x.summary as string) };
}
const app = (body: string, globals = '') => `${globals}\nvoid app_main(void){ printf("start\\n"); ${body} printf("done\\n"); }`;

describe('designated initialisers', () => {
  const body = (init: string) => `i2c_config_t conf = ${init}; printf("sda=%d clk=%d\\n", conf.sda_io_num, conf.master.clk_speed);`;
  it('.master.clk_speed (dotted path) keeps the program running', () => {
    const r = run(app(body('{ .mode = I2C_MODE_MASTER, .sda_io_num = 21, .scl_io_num = 22, .master.clk_speed = 400000 }')));
    expect(r.out).toEqual(['start', 'sda=21 clk=400000', 'done']);
expect(r.notices).toEqual([]);
  });
  it('nested braces and two dotted fields merge into one struct', () => {
    expect(run(app(body('{ .sda_io_num = 21, .master = { .clk_speed = 100000 } }'))).out).toEqual(['start', 'sda=21 clk=100000', 'done']);
    expect(run(app(`my_t c = { .a.b = 1, .a.c = 2 }; printf("%d %d\\n", c.a.b, c.a.c);`)).out).toEqual(['start', '1 2', 'done']);
    expect(run(app(`my_t c = { .a.b.c = 7 }; printf("%d\\n", c.a.b.c);`)).out).toEqual(['start', '7', 'done']);
  });
  it('[i] = array designators', () => {
    expect(run(app('int a[4] = { [2] = 5, [0] = 1 }; printf("%d %d %d\\n", a[0], a[1], a[2]);')).out).toEqual(['start', '1 0 5', 'done']);
  });
});

describe('failures are loud', () => {
  it('a parse guess is a notice with the line number', () => {
    const r = run(app('int x = ;'));
    expect(r.notices.some((n) => /line \d+/.test(n) && /parse/i.test(n))).toBe(true);
  });
  it('an internal stop in app_main is a notice', () => {
    const r = run('int f(int n){ return f(n+1); }\nvoid app_main(void){ printf("start\\n"); int x = f(0); printf("done\\n"); }');
    expect(r.out).toEqual(['start']);
    expect(r.notices.some((n) => /app_main stopped/.test(n))).toBe(true);
  });
});

describe('MicroPython syntax errors are loud and do not run', () => {
  const py = (code: string) => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Py check', activeBoardId: 'esp',
      boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.py', content: code }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 3; i++) e.step(20);
    return { out: (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean), notices: e.getProtocolEvents().filter((x: any) => x.bus === 'Sim').map((x: any) => x.summary as string) };
  };
  it('an unclosed bracket reports its line and nothing runs', () => {
    const r = py('print("a")\nx = (\nprint("hi")\n');
    expect(r.out).toEqual([]);
    expect(r.notices.some((n) => /Python syntax error on line 2/.test(n))).toBe(true);
  });
  it('a block statement without a colon is reported', () => {
    const r = py('print("a")\nif True\n    print("b")\n');
    expect(r.notices.some((n) => /line 2.*":"/.test(n))).toBe(true);
    expect(py('print("a")\ndef f(:\n  pass\n').notices.some((n) => /line 2/.test(n))).toBe(true);
  });
  it('valid code with brackets, strings and comments is not flagged', () => {
    const r = py('# note (\nprint("a:(")\nx = (1 + 2) * 3\nprint(x)\n');
    expect(r.notices).toEqual([]);
    expect(r.out).toContain('a:(');
  });
});

describe('user structs and enums (Arduino)', () => {
  const ino = (globals: string, body: string) => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Struct check', activeBoardId: 'esp',
      boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 3; i++) e.step(20);
    return { out: (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean), notices: e.getProtocolEvents().filter((x: any) => x.bus === 'Sim').map((x: any) => x.summary as string) };
  };
  it('struct with a nested struct member and designated init (.b.x = 2)', () => {
    const r = ino('struct P { int x; int y; }; struct S { int a; P b; };', 'S s = { .a = 1, .b.x = 2 }; Serial.println(s.a); Serial.println(s.b.x); Serial.println(s.b.y);');
    expect(r.out).toEqual(['1', '2', '0']);
    expect(r.notices).toEqual([]);
  });
  it('typedef struct, positional init, default zero init', () => {
    const r = ino('typedef struct { int a; int b; } Q;', 'Q q = {3, 4}; Q z; Serial.println(q.b); Serial.println(z.a);');
    expect(r.out).toEqual(['4', '0']);
  });
  it('enum constants and enum-typed variables', () => {
    const r = ino('enum Color { RED, GREEN = 5, BLUE };', 'Color c = BLUE; Serial.println(RED); Serial.println(GREEN); Serial.println(c);');
    expect(r.out).toEqual(['0', '5', '6']);
  });
});
