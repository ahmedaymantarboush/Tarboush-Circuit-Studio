// AVR attachInterrupt takes an interrupt NUMBER, not a pin. Source opened: ArduinoCore-avr variants/standard/pins_arduino.h
// (digitalPinToInterrupt: pin 2 -> 0, pin 3 -> 1, else NOT_AN_INTERRUPT) and variants/mega/pins_arduino.h (2 -> 0, 3 -> 1, 18..21 -> 23 - pin).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, pin: string, code: string, script: boolean[]) {
  const btn = { id: 'btn', kind: 'pushbutton', x: 300, y: 0, props: { pressed: false } as Record<string, unknown> };
  const e = new SimulationEngine({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Avr interrupt check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [btn],
    wires: [{ id: 'a', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'btn', pinId: 'A' } }, { id: 'c', from: { nodeId: 'btn', pinId: 'B' }, to: { nodeId: 'b', pinId: 'GND' } }],
  } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  for (const down of script) { btn.props.pressed = down; for (let i = 0; i < 3; i++) e.step(20); }
  const out = (e.getSerialLogs().b ?? '').split(/\r?\n/).filter(Boolean);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const sk = (pin: number, attach: string) => `volatile int hits = 0; void isr() { hits++; }
void setup() { Serial.begin(115200); pinMode(${pin}, INPUT_PULLUP); ${attach} }
void loop() { Serial.println(hits); delay(20); }`;
const lastOut = (r: { out: string[] }) => r.out[r.out.length - 1];

describe('digitalPinToInterrupt on AVR boards', () => {
  const p = (board: string, expr: string) => run(board, 'D2', `void setup() { Serial.begin(115200); Serial.println(${expr}); } void loop() { delay(20); }`, []).out[0];
  it('uno: pins 2 and 3 are interrupts 0 and 1, other pins are NOT_AN_INTERRUPT (-1)', () => {
    expect(p('arduino-uno', 'digitalPinToInterrupt(2)')).toBe('0');
    expect(p('arduino-uno', 'digitalPinToInterrupt(3)')).toBe('1');
    expect(p('arduino-uno', 'digitalPinToInterrupt(4)')).toBe('-1');
    expect(p('arduino-uno', 'digitalPinToInterrupt(13)')).toBe('-1');
    expect(p('arduino-nano', 'digitalPinToInterrupt(3)')).toBe('1');
    expect(p('arduino-pro-mini-5v', 'digitalPinToInterrupt(3)')).toBe('1');
    expect(p('arduino-pro-mini-3v3', 'digitalPinToInterrupt(4)')).toBe('-1');
  });
  it('mega: 2->0, 3->1, 21->2, 20->3, 19->4, 18->5, others -1', () => {
    expect(p('arduino-mega', 'digitalPinToInterrupt(2)')).toBe('0');
    expect(p('arduino-mega', 'digitalPinToInterrupt(3)')).toBe('1');
    expect(p('arduino-mega', 'digitalPinToInterrupt(21)')).toBe('2');
    expect(p('arduino-mega', 'digitalPinToInterrupt(20)')).toBe('3');
    expect(p('arduino-mega', 'digitalPinToInterrupt(19)')).toBe('4');
    expect(p('arduino-mega', 'digitalPinToInterrupt(18)')).toBe('5');
    expect(p('arduino-mega', 'digitalPinToInterrupt(4)')).toBe('-1');
    expect(p('arduino-mega', 'digitalPinToInterrupt(17)')).toBe('-1');
  });
});

describe('attachInterrupt on AVR takes the interrupt number', () => {
  it('uno: attachInterrupt(digitalPinToInterrupt(2)) and the legacy attachInterrupt(0) both watch pin 2', () => {
    expect(lastOut(run('arduino-uno', 'D2', sk(2, 'attachInterrupt(digitalPinToInterrupt(2), isr, FALLING);'), [true, false, true, false]))).toBe('2');
    expect(lastOut(run('arduino-uno', 'D2', sk(2, 'attachInterrupt(0, isr, FALLING);'), [true, false, true, false]))).toBe('2');
  });
  it('uno: interrupt 1 is pin 3, not pin 1', () => {
    expect(lastOut(run('arduino-uno', 'D3', sk(3, 'attachInterrupt(1, isr, FALLING);'), [true, false, true, false]))).toBe('2');
  });
  it('uno: a raw pin number that is not an interrupt number is refused loudly (attachInterrupt(2, ...) would be interrupt 2, which the Uno does not have)', () => {
    const r = run('arduino-uno', 'D2', sk(2, 'attachInterrupt(2, isr, FALLING);'), [true, false, true, false]);
    expect(lastOut(r)).toBe('0');
    expect(r.notices.filter((x) => /attachInterrupt/.test(x)).length).toBe(1);
  });
  it('uno: attachInterrupt(digitalPinToInterrupt(4)) (NOT_AN_INTERRUPT) is refused loudly', () => {
    const r = run('arduino-uno', 'D4', sk(4, 'attachInterrupt(digitalPinToInterrupt(4), isr, FALLING);'), [true, false]);
    expect(lastOut(r)).toBe('0');
    expect(r.notices.filter((x) => /attachInterrupt/.test(x)).length).toBe(1);
  });
  it('mega: interrupt 2 is pin 21 and detachInterrupt(2) stops it', () => {
    expect(lastOut(run('arduino-mega', 'D21', sk(21, 'attachInterrupt(2, isr, FALLING);'), [true, false, true, false]))).toBe('2');
    const code = sk(21, 'attachInterrupt(digitalPinToInterrupt(21), isr, FALLING);').replace('delay(20); }', 'if (hits >= 1) detachInterrupt(digitalPinToInterrupt(21)); delay(20); }');
    expect(lastOut(run('arduino-mega', 'D21', code, [true, false, true, false]))).toBe('1');
  });
  it('uno: detachInterrupt(0) stops the handler on pin 2', () => {
    const code = sk(2, 'attachInterrupt(0, isr, FALLING);').replace('delay(20); }', 'if (hits >= 1) detachInterrupt(0); delay(20); }');
    expect(lastOut(run('arduino-uno', 'D2', code, [true, false, true, false]))).toBe('1');
  });
});

describe('AVR boards without an interrupt table are loud', () => {
  const kinds = ['atmega328p-dip28', 'atmega32a-dip40', 'atmega16a-dip40', 'attiny85-dip8', 'attiny84-dip14', 'attiny2313-dip20'];
  const only = (board: string, body: string) => run(board, 'PD2', `void isr(){} void setup() { Serial.begin(115200); ${body} } void loop() { delay(20); }`, []).notices;
  it.each(kinds)('%s: digitalPinToInterrupt', (k) => {
    expect(only(k, 'int n = digitalPinToInterrupt(2);').join('|')).toMatch(/digitalPinToInterrupt\(\): the simulator did not model this fully/);
  });
  it.each(kinds)('%s: attachInterrupt', (k) => {
    expect(only(k, 'attachInterrupt(0, isr, FALLING);').join('|')).toMatch(/attachInterrupt\(\): the simulator did not model this fully/);
  });
  it('detachInterrupt', () => {
    expect(only('atmega328p-dip28', 'detachInterrupt(0);').join('|')).toMatch(/detachInterrupt\(\): the simulator did not model this fully/);
  });
  it('modelled boards stay silent', () => {
    for (const k of ['arduino-uno', 'arduino-nano', 'arduino-mega', 'arduino-pro-mini-5v']) expect(only(k, 'attachInterrupt(digitalPinToInterrupt(2), isr, FALLING); detachInterrupt(0);')).toEqual([]);
  });
  it('non-AVR boards stay silent', () => {
    expect(only('esp32-s3', 'attachInterrupt(digitalPinToInterrupt(4), isr, FALLING); detachInterrupt(4);')).toEqual([]);
  });
});
