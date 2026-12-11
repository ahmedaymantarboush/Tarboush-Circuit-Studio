// Calls on library objects the simulator does not implement must give a loud Sim notice, never a silent 0.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function notices(board: string, body: string, inc = '') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Method check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `${inc}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
}
const has = (n: string[], re: RegExp) => n.some((x) => re.test(x));

describe('unknown or unimplemented methods are loud', () => {
  for (const board of ['arduino-uno', 'esp32-s3']) {
    it(`${board}: Serial, Wire, SPI`, () => {
      expect(has(notices(board, 'Serial.foo();'), /Serial\.foo\(\) is not implemented/)).toBe(true);
      expect(has(notices(board, 'Wire.begin(); Wire.foo();'), /Wire\.foo\(\) is not implemented/)).toBe(true);
      // SPI.transfer(v) is implemented now: one byte on the board's own SPI pads, answered by the parts on the bus.
      // The buffer form is not, and stays loud rather than silently doing nothing.
      expect(has(notices(board, 'SPI.begin(); SPI.transfer(1);', '#include <SPI.h>'), /SPI\.transfer\(\) is not implemented/)).toBe(false);
      expect(has(notices(board, 'SPI.begin(); SPI.foo();', '#include <SPI.h>'), /SPI\.foo\(\) is not implemented/)).toBe(true);
    });
  }
  it('ESP32: WiFi, ESP, Serial1', () => {
    expect(has(notices('esp32-s3', 'WiFi.foo();', '#include <WiFi.h>'), /WiFi\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', 'ESP.foo();'), /ESP\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('esp32-s3', 'Serial1.foo();'), /Serial1\.foo\(\) is not implemented/)).toBe(true);
  });
  it('Servo and LCD', () => {
    expect(has(notices('arduino-uno', 'Servo s; s.attach(9); s.foo();', '#include <Servo.h>'), /Servo\.foo\(\) is not implemented/)).toBe(true);
    expect(has(notices('arduino-uno', 'LiquidCrystal_I2C l(0x27,16,2); l.init(); l.foo();', '#include <LiquidCrystal_I2C.h>'), /LiquidCrystal\.foo\(\) is not implemented/)).toBe(true);
  });
  it('implemented and no-effect calls stay quiet', () => {
    const n = notices('arduino-uno', 'Serial.println(1); Serial.flush(); Serial.setTimeout(10); Wire.begin(); Wire.setClock(400000); SPI.begin(); SPI.beginTransaction(0); SPI.endTransaction(); SPI.setClockDivider(4); SPI.setBitOrder(MSBFIRST); SPI.setDataMode(0); Servo s; s.attach(9); s.write(90);', '#include <SPI.h>\n#include <Servo.h>');
    expect(n).toEqual([]);
  });
  it('SPISettings(), lcd.backlight(), NeoPixel numPixels/fill are quiet; lcd.noBacklight() is not', () => {
    expect(notices('arduino-uno', 'SPI.begin(); SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0)); SPI.endTransaction(); SPISettings st(4000000, MSBFIRST, SPI_MODE0);', '#include <SPI.h>')).toEqual([]);
    expect(notices('arduino-uno', 'LiquidCrystal_I2C l(0x27,16,2); l.init(); l.backlight();', '#include <LiquidCrystal_I2C.h>')).toEqual([]);
    expect(has(notices('arduino-uno', 'LiquidCrystal_I2C l(0x27,16,2); l.init(); l.noBacklight();', '#include <LiquidCrystal_I2C.h>'), /LiquidCrystal\.noBacklight\(\) is not implemented/)).toBe(true);
    expect(notices('esp32-s3', 'Adafruit_NeoPixel p(8, 5, NEO_GRB + NEO_KHZ800); p.begin(); Serial.println(p.numPixels()); p.fill(p.Color(1, 2, 3)); p.fill(0xff0000, 2, 3); p.show();', '#include <Adafruit_NeoPixel.h>')).toEqual([]);
  });
});
