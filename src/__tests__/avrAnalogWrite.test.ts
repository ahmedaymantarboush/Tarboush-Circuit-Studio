// AVR analogWrite (ArduinoCore-avr wiring_analog.c, opened): 0 -> digitalWrite LOW, 255 -> HIGH, a pin without a timer gets
// digitalWrite(val < 128 ? LOW : HIGH), a timer pin loads OCRn with the low 8 bits. Timer pins from variants/standard and variants/mega pins_arduino.h.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function drive(board: string, pin: number, val: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Aw', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ analogWrite(${pin}, ${val}); } void loop(){ delay(10); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  const d = (e as any).runners.get('b').getPinDrives()[`b:GPIO${pin}`] as { mode: string; digitalHigh: boolean; pwmDuty: number };
  return d;
}

describe('analogWrite on AVR boards', () => {
  it('uno: a non-PWM pin is a plain digital level (127 LOW, 128 HIGH)', () => {
    expect(drive('arduino-uno', 4, '127')).toMatchObject({ mode: 'output', digitalHigh: false, pwmDuty: 0 });
    expect(drive('arduino-uno', 4, '128')).toMatchObject({ mode: 'output', digitalHigh: true, pwmDuty: 0 });
    expect(drive('arduino-uno', 13, '200')).toMatchObject({ mode: 'output', digitalHigh: true });
    expect(drive('arduino-uno', 13, '50')).toMatchObject({ mode: 'output', digitalHigh: false });
  });
  it('uno: PWM pins 3 5 6 9 10 11 keep a duty', () => {
    for (const p of [3, 5, 6, 9, 10, 11]) {
      const d = drive('arduino-uno', p, '51');
      expect(d.mode).toBe('pwm');
      expect(d.pwmDuty).toBeCloseTo(0.2, 5);
    }
  });
  it('uno: pins next to a PWM pin are not PWM', () => {
    for (const p of [2, 4, 7, 8, 12]) expect(drive('arduino-uno', p, '51').mode).toBe('output');
  });
  it('0 and 255 are digital levels even on a PWM pin', () => {
    expect(drive('arduino-uno', 9, '0')).toMatchObject({ mode: 'output', digitalHigh: false });
    expect(drive('arduino-uno', 9, '255')).toMatchObject({ mode: 'output', digitalHigh: true });
    expect(drive('arduino-uno', 4, '0')).toMatchObject({ mode: 'output', digitalHigh: false });
    expect(drive('arduino-uno', 4, '255')).toMatchObject({ mode: 'output', digitalHigh: true });
  });
  it('a value above 255 loads the low 8 bits on a PWM pin (300 -> 44), a negative one wraps (-1 -> 255)', () => {
    expect(drive('arduino-uno', 9, '300').pwmDuty).toBeCloseTo(44 / 255, 5);
    expect(drive('arduino-uno', 9, '256')).toMatchObject({ mode: 'pwm', pwmDuty: 0 });
    expect(drive('arduino-uno', 9, '-5').pwmDuty).toBeCloseTo(251 / 255, 5);
  });
  it('a value above 255 on a non-PWM pin is HIGH, a negative one LOW', () => {
    expect(drive('arduino-uno', 4, '300').digitalHigh).toBe(true);
    expect(drive('arduino-uno', 4, '-5').digitalHigh).toBe(false);
  });
  it('nano and pro mini share the standard table', () => {
    for (const b of ['arduino-nano', 'arduino-pro-mini-5v', 'arduino-pro-mini-3v3']) {
      expect(drive(b, 5, '100').mode).toBe('pwm');
      expect(drive(b, 4, '100').mode).toBe('output');
    }
  });
  it('mega: 2..13 and 44..46 are PWM, the rest are not', () => {
    for (const p of [2, 7, 13, 44, 45, 46]) expect(drive('arduino-mega', p, '100').mode).toBe('pwm');
    for (const p of [14, 22, 43, 47, 53]) expect(drive('arduino-mega', p, '100').mode).toBe('output');
  });
  it('esp32 keeps PWM on any pin', () => {
    expect(drive('esp32-s3', 4, '100').mode).toBe('pwm');
  });
});

describe('analogWrite on AVR kinds without a PWM table is loud', () => {
  const notes = (board: string, pin: number) => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Aw', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: `void setup(){ analogWrite(${pin}, 100); } void loop(){ delay(10); }` }] }, components: [], wires: [] } as any);
    for (let i = 0; i < 3; i++) e.step(20);
    return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? '')).join('|');
  };
  it.each(['atmega328p-dip28', 'atmega32a-dip40', 'atmega16a-dip40', 'attiny85-dip8', 'attiny84-dip14', 'attiny2313-dip20'])('%s', (k) => {
    expect(notes(k, 1)).toMatch(/analogWrite\(\): the simulator did not model this fully.*PWM pin table of /);
  });
  it('modelled AVR boards and ESP32 are silent', () => {
    for (const b of ['arduino-uno', 'arduino-nano', 'arduino-mega', 'arduino-pro-mini-5v', 'esp32-s3']) expect(notes(b, 4)).toBe('');
  });
});
