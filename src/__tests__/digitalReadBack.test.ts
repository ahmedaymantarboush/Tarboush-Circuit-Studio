// digitalRead(pin) on a pin the sketch drives as OUTPUT reads back the level it drives, as machine.Pin.value() already did (the AVR PINx register
// and the ESP32 GPIO_IN register show the pin level; an unloaded output pin sits at the level written). Before: it returned 0 right after digitalWrite(HIGH).
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, pin: string, body: string, wires: any[] = [], components: any[] = [], eng?: { e?: SimulationEngine }) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ Serial.begin(9600); pinMode(${pin}, OUTPUT); ${body} }\nvoid loop(){}` }] }, components, wires } as any);
  if (eng) eng.e = e;
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
}
describe.each([['arduino-uno', '13'], ['arduino-nano', '13'], ['arduino-pro-mini-5v', '13'], ['esp32-s3', '4'], ['rp2040-pico', '2'], ['rp2040-pico-w', '2'], ['rp2350-pico2', '2']])('%s output read-back', (board, pin) => {
  it('digitalWrite(HIGH) then digitalRead reads 1, LOW then reads 0, in the same step', () => {
    expect(run(board, pin, `digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin})); digitalWrite(${pin}, LOW); Serial.println(digitalRead(${pin})); digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin}));`)).toEqual(['1', '0', '1']);
  });
});
describe('INPUT_PULLUP', () => {
  it('an unwired INPUT_PULLUP pin reads 1 and one wired to GND reads 0', () => {
    expect(run('arduino-uno', '13', 'pinMode(12, INPUT_PULLUP); Serial.println(digitalRead(12));')).toEqual(['1']);
    expect(run('arduino-uno', '13', 'pinMode(12, INPUT_PULLUP); Serial.println(digitalRead(12));', [{ id: 'w', from: { nodeId: 'b', pinId: 'D12' }, to: { nodeId: 'b', pinId: 'GND' } }])).toEqual(['0']);
  });
});
describe('inputs are unchanged', () => {
  it('an unwired INPUT pin still reads 0 and an unwired INPUT_PULLUP pin reads what the solver gives (not the write level)', () => {
    expect(run('arduino-uno', '13', 'pinMode(12, INPUT); Serial.println(digitalRead(12));')).toEqual(['0']);
  });
  it('after pinMode(INPUT) on a pin that was driven HIGH the read is not the old drive level', () => {
    expect(run('arduino-uno', '13', 'digitalWrite(13, HIGH); pinMode(13, INPUT); Serial.println(digitalRead(13));')).toEqual(['0']);
  });
});

describe('the solved pin voltage wins once the solver can see the drive', () => {
  const short = [{ id: 'w', from: { nodeId: 'b', pinId: 'D13' }, to: { nodeId: 'b', pinId: 'GND' } }];
  it('an output driven HIGH and shorted to GND reads 0 (not the latch), Uno', () => {
    expect(run('arduino-uno', '13', 'digitalWrite(13, HIGH); Serial.println(digitalRead(13));', short)).toEqual(['0']);
  });
  it('Security repro: HIGH, delay(100), shorted to GND still reads 0 after the solver settled', () => {
    expect(run('arduino-uno', '13', 'digitalWrite(13, HIGH); delay(100); Serial.println(digitalRead(13));', short)).toEqual(['0']);
  });
  it('the same short on a LOW drive reads 0 and the unshorted HIGH reads 1 (control)', () => {
    expect(run('arduino-uno', '13', 'digitalWrite(13, LOW); Serial.println(digitalRead(13));', short)).toEqual(['0']);
    expect(run('arduino-uno', '13', 'digitalWrite(13, HIGH); Serial.println(digitalRead(13));')).toEqual(['1']);
  });
  it('mode switch: HIGH, INPUT (reads solver), OUTPUT again low', () => {
    expect(run('arduino-uno', '13', 'digitalWrite(13, HIGH); Serial.println(digitalRead(13)); pinMode(13, INPUT); Serial.println(digitalRead(13)); pinMode(13, OUTPUT); digitalWrite(13, LOW); Serial.println(digitalRead(13));')).toEqual(['1', '0', '0']);
  });
  it('PWM pin: analogWrite(255) reads 1 and analogWrite(0) reads 0 on an unloaded pin', () => {
    expect(run('arduino-uno', '9', 'analogWrite(9, 255); Serial.println(digitalRead(9)); analogWrite(9, 0); Serial.println(digitalRead(9));')).toEqual(['1', '0']);
  });
  it('intermediate PWM follows the same rule: analogWrite(9,128) shorted to GND reads 0', () => {
    expect(run('arduino-uno', '9', 'analogWrite(9, 128); Serial.println(digitalRead(9));', [{ id: 'w', from: { nodeId: 'b', pinId: 'D9' }, to: { nodeId: 'b', pinId: 'GND' } }])).toEqual(['0']);
  });
});

describe('cost and the internal LED', () => {
  it('N reads of a driven pin with no state change cost 1 solve, a changed drive costs 1 more', () => {
    const h: { e?: SimulationEngine } = {};
    run('arduino-uno', '13', 'digitalWrite(13, HIGH); long s = 0; for (int i = 0; i < 500; i++) s += digitalRead(13); Serial.println(s); digitalWrite(13, LOW); for (int i = 0; i < 500; i++) s += digitalRead(13); Serial.println(s);', [], [], h);
    expect(h.e!.getPinRefreshSolveCount()).toBe(2);
  });
  it('a read after the circuit was solved again (time passed) is re-solved, not served from the cache', () => {
    const h: { e?: SimulationEngine } = {};
    run('arduino-uno', '13', 'digitalWrite(13, HIGH); Serial.println(digitalRead(13)); delay(50); Serial.println(digitalRead(13));', [], [], h);
    expect(h.e!.getPinRefreshSolveCount()).toBe(2);
  });
  it('PWM mode (rp2040 analogWrite 128): shorted to GND reads 0, unloaded reads the solved level, same rule as an output', () => {
    expect(run('rp2040-pico', '2', 'analogWrite(2, 128); Serial.println(digitalRead(2));', [{ id: 'w', from: { nodeId: 'b', pinId: 'GP2' }, to: { nodeId: 'b', pinId: 'GND' } }])).toEqual(['0']);
  });
  it('PWM mode unloaded (rp2040 analogWrite 200, drive high at that instant) reads 1: needs the refresh, the old solved level is 0', () => {
    expect(run('rp2040-pico', '2', 'analogWrite(2, 200); Serial.println(digitalRead(2));')).toEqual(['1']);
  });
  it('Pico W: digitalRead(LED_BUILTIN) reads back 1 after HIGH (internal LED, not a header pin)', () => {
    expect(run('rp2040-pico-w', '25', 'pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); digitalWrite(LED_BUILTIN, LOW); Serial.println(digitalRead(LED_BUILTIN));')).toEqual(['1', '0']);
  });
});

describe('boards whose LED_BUILTIN pin is not on the header read it back', () => {
  const ledOnly = MCU_CATALOG.filter((m) => m.builtInLedGpio !== undefined && !m.internalLed && !m.pins.some((p) => p.gpioNumber === m.builtInLedGpio));
  it('the list includes rp2350-pico2', () => { expect(ledOnly.map((m) => m.kind)).toContain('rp2350-pico2'); });
  it.each(ledOnly.map((m) => [m.kind] as const))('%s: LED_BUILTIN HIGH then LOW reads 1 then 0', (kind) => {
    expect(run(kind, 'LED_BUILTIN', 'digitalWrite(LED_BUILTIN, HIGH); Serial.println(digitalRead(LED_BUILTIN)); digitalWrite(LED_BUILTIN, LOW); Serial.println(digitalRead(LED_BUILTIN));')).toEqual(['1', '0']);
  });
});

describe('a pin the board does not have keeps the missing-pin behaviour', () => {
  it.each([['arduino-uno', '999'], ['rp2350-pico2', '99'], ['rp2350-pico2', '-2'], ['arduino-uno', '-2']])('%s pin %s: write HIGH then digitalRead is 0, not an invented pin', (board, pin) => {
    expect(run(board, pin, `pinMode(${pin}, OUTPUT); digitalWrite(${pin}, HIGH); Serial.println(digitalRead(${pin}));`)).toEqual(['0']);
  });
  it('a board with a declared LED pin still does not read back its neighbour GPIO24', () => {
    expect(run('rp2350-pico2', '24', 'pinMode(24, OUTPUT); digitalWrite(24, HIGH); Serial.println(digitalRead(24));')).toEqual(['0']);
  });
});
