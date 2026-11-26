// Serial input, Serial2, touchRead and temperatureRead in the interpreter (generic-model; values are host-set, not silicon).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

function project(code: string): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Serial input check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [],
  };
}
const lines = (e: SimulationEngine) => (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean);

describe('Serial input', () => {
  it('available/read/parseInt see text sent from the monitor', () => {
    const e = new SimulationEngine(project(`void setup(){ Serial.begin(115200); }
void loop(){ if (Serial.available()) { int v = Serial.parseInt(); Serial.println(v * 2); } delay(10); }`));
    e.step(20);
    e.sendSerialInput('esp', '21\n');
    for (let i = 0; i < 3; i++) e.step(20);
    expect(lines(e)).toContain('42');
  });
  it('readStringUntil reads a line and read returns -1 when empty', () => {
    const e = new SimulationEngine(project(`void setup(){ Serial.begin(115200); Serial.println(Serial.read()); }
void loop(){ if (Serial.available()) { String s = Serial.readStringUntil('\\n'); Serial.println(s); } delay(10); }`));
    e.step(20);
    e.sendSerialInput('esp', 'hello\n');
    for (let i = 0; i < 3; i++) e.step(20);
    expect(lines(e)).toContain('-1');
    expect(lines(e)).toContain('hello');
  });
});

describe('Serial2, touchRead, temperatureRead', () => {
  it('Serial2 calls do not raise the unsupported notice, and the sensors answer', () => {
    const e = new SimulationEngine(project(`void setup(){ Serial.begin(115200); Serial2.begin(9600, SERIAL_8N1, 16, 17); Serial2.println("x"); }
void loop(){ Serial.println(touchRead(4)); Serial.printf("%.1f\\n", temperatureRead()); delay(100); }`));
    for (let i = 0; i < 3; i++) e.step(100);
    const l = lines(e);
    expect(l).toContain('20000');
    expect(l).toContain('25.0');
    expect(l.join('\n')).not.toMatch(/unsupported/i);
  });
});

const rt = (e: SimulationEngine): any => (e as any).runners.get('esp');
const run2 = (code: string, feed: (e: SimulationEngine) => void, frames = 4) => {
  const e = new SimulationEngine(project(code));
  e.step(20);
  feed(e);
  for (let i = 0; i < frames; i++) e.step(20);
  return e;
};

describe('Serial1 and Serial2 are their own streams', () => {
  const code = `void setup(){ Serial.begin(115200); Serial2.begin(9600); Serial2.println("tx2"); Serial1.print("tx1"); }
void loop(){ Serial.println(Serial2.available()); if (Serial2.available()) { Serial.println(Serial2.read()); } delay(10); }`;
  it('their output stays off the monitor and lands in their own TX log', () => {
    const e = run2(code, () => {});
    expect(lines(e).join('|')).not.toMatch(/tx1|tx2/);
    expect(rt(e).getUartTx(2)).toBe('tx2\r\n');
    expect(rt(e).getUartTx(1)).toBe('tx1');
  });
  it('monitor input does not reach Serial2, and Serial2 input does not reach the monitor queue', () => {
    const e = run2(code, (x) => x.sendSerialInput('esp', 'abc'));
    expect(lines(e).filter((l) => !l.startsWith('>')).every((l) => l === '0')).toBe(true);
    const e2 = run2(code, () => {}, 0);
    rt(e2).sendUartRx(2, 'A');
    for (let i = 0; i < 3; i++) e2.step(20);
    expect(lines(e2)).toContain('65');
  });
});

describe('Serial parsing follows Arduino Stream', () => {
  const feedRun = (src: string, input: string) => lines(run2(`void setup(){ Serial.begin(115200); }
void loop(){ ${src} delay(10); }`, (x) => x.sendSerialInput('esp', input), 6)).filter((l) => !l.startsWith('>'));
  it('peek and read on an empty queue return -1', () => {
    expect(feedRun('Serial.println(Serial.peek()); Serial.println(Serial.read());', '')[0]).toBe('-1');
  });
  it("parseInt('1.2.3') reads 1 first, then 2, then 3", () => {
    const l = feedRun('if (Serial.available()) { Serial.println(Serial.parseInt()); }', '1.2.3');
    expect(l.slice(0, 3)).toEqual(['1', '2', '3']);
  });
  it("a lone '-' parses to 0 and '-5x' to -5", () => {
    expect(feedRun('if (Serial.available()) { Serial.println(Serial.parseInt()); }', '-')[0]).toBe('0');
    expect(feedRun('if (Serial.available()) { Serial.println(Serial.parseInt()); }', '-5x')[0]).toBe('-5');
  });
  it('parseFloat takes one decimal point', () => {
    expect(feedRun('if (Serial.available()) { Serial.printf("%.2f\\n", Serial.parseFloat()); }', '3.14.5')[0]).toBe('3.14');
  });
  it('readStringUntil consumes the stop character and leaves the rest', () => {
    const l = feedRun(`if (Serial.available()) { String a = Serial.readStringUntil(','); Serial.println(a); Serial.println(Serial.available()); }`, 'ab,cd');
    expect(l.slice(0, 2)).toEqual(['ab', '2']);
  });
  it('the RX queue is bounded', () => {
    const e = run2('void setup(){ Serial.begin(115200); } void loop(){ delay(10); }', () => {}, 0);
    rt(e).sendSerialRx('x'.repeat(10000));
    const q: number[] = (rt(e) as any).serialRx[0];
    expect(q.length).toBe(4096);
  });
});

describe('Serial2 TX log and parseInt stop rules', () => {
  it('the TX log keeps only the last 4096 characters', () => {
    const chunk = 'a'.repeat(1000);
    const e = run2(`void setup(){ Serial.begin(115200); ${('Serial2.print("' + chunk + '"); ').repeat(5)}Serial2.print("END"); } void loop(){ delay(10); }`, () => {}, 2);
    const tx: string = rt(e).getUartTx(2);
    expect(tx.length).toBe(4096);
    expect(tx.endsWith('aEND')).toBe(true);
  });
  it("parseInt('5-3') stops at 5, then reads -3", () => {
    const l = lines(run2(`void setup(){ Serial.begin(115200); }
void loop(){ if (Serial.available()) { Serial.println(Serial.parseInt()); } delay(10); }`, (x) => x.sendSerialInput('esp', '5-3'), 6)).filter((x) => !x.startsWith('>'));
    expect(l.slice(0, 2)).toEqual(['5', '-3']);
  });
});
