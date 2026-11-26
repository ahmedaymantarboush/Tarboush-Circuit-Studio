// Wire buffers: 32 bytes on AVR (ArduinoCore-avr Wire.h), 128 on arduino-esp32 (Wire.h I2C_BUFFER_LENGTH); sources opened for this round.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(board: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Wire check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `#include <Wire.h>\nvoid setup(){ Serial.begin(9600); Wire.begin(); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}

describe('Wire TX buffer', () => {
  const loop = (n: number) => `Wire.beginTransmission(0x3C); int total = 0; for (int i = 0; i < ${n}; i++) { total += Wire.write(i); } Serial.println(total);`;
  it('Uno: single-byte writes beyond 32 return 0', () => {
    expect(run('arduino-uno', loop(40))).toEqual(['32']);
  });
  it('ESP32: 128-byte buffer', () => {
    expect(run('esp32-s3', loop(40))).toEqual(['40']);
    expect(run('esp32-s3', loop(130))).toEqual(['128']);
  });
  it('bulk write return: AVR reports the requested count, ESP32 the bytes written', () => {
    const code = 'uint8_t d[40]; for (int i = 0; i < 40; i++) d[i] = i; Wire.beginTransmission(0x3C); Serial.println(Wire.write(d, 40)); Serial.println(Wire.write(d, 40)); ';
    expect(run('arduino-uno', code)).toEqual(['40', '40']);
    expect(run('esp32-s3', 'uint8_t d[100]; Wire.beginTransmission(0x3C); Serial.println(Wire.write(d, 100)); Serial.println(Wire.write(d, 100));')).toEqual(['100', '28']);
  });
  it('no device: endTransmission is 2 (NACK on address), requestFrom returns 0', () => {
    expect(run('arduino-uno', 'Wire.beginTransmission(0x3C); Wire.write(1); Serial.println(Wire.endTransmission()); Serial.println(Wire.requestFrom(0x3C, 4));')).toEqual(['2', '0']);
  });
});
