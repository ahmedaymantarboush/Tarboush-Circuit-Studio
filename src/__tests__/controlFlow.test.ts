// break/continue from nested blocks, and switch/case (fall-through, default, chars, break inside nested blocks, continue through a switch).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(globals: string, body: string, steps = 6) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Flow check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${globals}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < steps; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const o = (g: string, b: string) => run(g, b).out;

describe('break and continue from nested blocks', () => {
  it('break inside an if block leaves a while(true)', () => {
    expect(o('', 'int c=0; while(true){ if(c>=3){ break; } c++; } Serial.println(c);')).toEqual(['3']);
  });
  it('continue inside an if block skips the rest of the body', () => {
    expect(o('', 'int c=0; for(int i=0;i<5;i++){ if(i==2){ continue; } c+=10; } Serial.println(c);')).toEqual(['40']);
  });
  it('break from two nested blocks leaves only the inner loop', () => {
    expect(o('', 'int n=0; for(int i=0;i<3;i++){ for(int j=0;j<5;j++){ if(j==1){ if(i>=0){ break; } } n++; } n+=100; } Serial.println(n);')).toEqual(['303']);
  });
  it('continue in a do-while goes to the condition', () => {
    expect(o('', 'int i=0; int c=0; do { i++; if(i==2){ continue; } c++; } while(i<4); Serial.println(c);')).toEqual(['3']);
  });
});

describe('switch / case', () => {
  it('runs only the matching case and stops at break', () => {
    expect(o('', 'int c=2; switch(c){ case 1: Serial.println("one"); break; case 2: Serial.println("two"); break; default: Serial.println("d"); } Serial.println("end");')).toEqual(['two', 'end']);
  });
  it('falls through without break, and default when nothing matches', () => {
    expect(o('', 'int c=1; switch(c){ case 1: Serial.println("a"); case 2: Serial.println("b"); break; case 3: Serial.println("c"); } switch(9){ case 1: Serial.println("x"); break; default: Serial.println("dflt"); }')).toEqual(['a', 'b', 'dflt']);
  });
  it('a default in the middle falls through to the next case', () => {
    expect(o('', 'switch(7){ case 1: Serial.println("1"); break; default: Serial.println("d"); case 2: Serial.println("2"); }')).toEqual(['d', '2']);
  });
  it('switch on a char with char labels', () => {
    expect(o('', 'char k = \'b\'; switch(k){ case \'a\': Serial.println("A"); break; case \'b\': Serial.println("B"); break; } int n = 66; switch(n){ case \'B\': Serial.println("n is B"); break; }')).toEqual(['B', 'n is B']);
  });
  it('enum and constant labels', () => {
    expect(o('enum Mode { OFF, ON, AUTO }; const int LIM = 5;', 'Mode m = AUTO; switch(m){ case OFF: Serial.println("off"); break; case AUTO: Serial.println("auto"); break; } switch(5){ case LIM: Serial.println("lim"); break; }')).toEqual(['auto', 'lim']);
  });
  it('break inside an if block in a case leaves the switch only', () => {
    expect(o('', 'int c=1; switch(c){ case 1: if(c==1){ Serial.println("in"); break; } Serial.println("not here"); case 2: Serial.println("not here either"); } Serial.println("after");')).toEqual(['in', 'after']);
  });
  it('continue inside a switch in a loop continues the loop', () => {
    expect(o('', 'int s=0; for(int i=0;i<4;i++){ switch(i){ case 1: continue; default: break; } s+=10; } Serial.println(s);')).toEqual(['30']);
  });
  it('break in a switch inside a loop does not end the loop', () => {
    expect(o('', 'int s=0; for(int i=0;i<3;i++){ switch(i){ case 0: s+=1; break; case 1: s+=10; break; default: s+=100; } } Serial.println(s);')).toEqual(['111']);
  });
  it('switch in a helper function that returns', () => {
    expect(o('int f(int x){ switch(x){ case 1: return 10; case 2: return 20; } return 0; }', 'Serial.println(f(2)); Serial.println(f(1)); Serial.println(f(5));')).toEqual(['20', '10', '0']);
  });
  it('sync (helper function) switch: break stops the case, code after the switch runs', () => {
    expect(o('int g(int x){ int r = 0; switch(x){ case 1: r = 5; break; case 2: r = 7; break; default: r = 1; } return r + 100; }', 'Serial.println(g(1)); Serial.println(g(2)); Serial.println(g(3));')).toEqual(['105', '107', '101']);
  });
  it('no parse or not-implemented notice for a switch', () => {
    const r = run('', 'switch(1){ case 1: Serial.println("x"); break; }');
    expect(r.notices.filter((n) => /Could not parse|not implemented/.test(n))).toEqual([]);
  });
});
