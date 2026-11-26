// Adafruit_NeoPixel API as documented by the library: Color(r,g,b) packs 0x00RRGGBB, setPixelColor(n, packed) and
// setPixelColor(n, r, g, b) are equivalent, the pixel array has the constructor's count.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const sample = (id: string) => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === id)!.project))).project;
const go = (kinds: string[], code: string) => {
  const p = sample('avr-uno-lcd-servo');
  for (const k of kinds) p.components.push({ id: k, kind: k, x: 0, y: 0, props: {} } as never);
  p.fileGroups[p.boards[0].activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
  const e = new SimulationEngine(p);
  for (let i = 0; i < 30; i++) e.step(50);
  return { e, serial: e.getSerialLogs()[p.boards[0].id] ?? '', px: e.getPeripheralState().neopixels };
};
const SK = (n: number, body: string) => `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(${n}, 6, NEO_GRB + NEO_KHZ800);
void setup() { Serial.begin(9600); strip.begin(); ${body} strip.show(); }
void loop() {}
`;

describe('Adafruit_NeoPixel API on the neopixel parts', () => {
  it('Color() packs 0x00RRGGBB like the library', () => {
    const { serial } = go([], SK(8, 'Serial.println(strip.Color(1, 2, 3)); Serial.println(strip.Color(255, 0, 0));'));
    expect(serial.trim().split(/\r?\n/)).toEqual(['66051', '16711680']);
  });
  it('setPixelColor(n, packed) and setPixelColor(n, r, g, b) give the same pixel', () => {
    const { px } = go(['neopixel-ring-16'], SK(16, 'strip.setPixelColor(3, strip.Color(10, 20, 30)); strip.setPixelColor(4, 10, 20, 30);'));
    expect(px['neopixel-ring-16'][3]).toEqual([10, 20, 30]);
    expect(px['neopixel-ring-16'][4]).toEqual([10, 20, 30]);
  });
  it('the pixel array has the constructor count: 1 for a single pixel, 24 for a 24-LED strip', () => {
    expect(go(['neopixel-single'], SK(1, 'strip.setPixelColor(0, 5, 6, 7);')).px['neopixel-single']).toEqual([[5, 6, 7]]);
    const long = go(['neopixel-strip-8'], SK(24, 'strip.setPixelColor(20, 1, 1, 1); Serial.println(strip.numPixels());'));
    expect(long.px['neopixel-strip-8'].length).toBe(24);
    expect(long.px['neopixel-strip-8'][20]).toEqual([1, 1, 1]);
    expect(long.serial.trim()).toBe('24');
  });
  it('fill(packed) sets every pixel and clear() blanks them', () => {
    const { px } = go(['neopixel-ring-16'], SK(16, 'strip.fill(strip.Color(9, 8, 7));'));
    expect(px['neopixel-ring-16'].every((c) => c[0] === 9 && c[1] === 8 && c[2] === 7)).toBe(true);
    const cleared = go(['neopixel-ring-16'], SK(16, 'strip.fill(strip.Color(9, 8, 7)); strip.clear();'));
    expect(cleared.px['neopixel-ring-16'].every((c) => c[0] === 0 && c[1] === 0 && c[2] === 0)).toBe(true);
  });
});
