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

describe('Adafruit_NeoPixel API in sketches', () => {
  const rd = (n: number, body: string) => go(['neopixel-ring-16'], SK(n, body)).px['neopixel-ring-16'];
  it('Color(r,g,b,w) puts white in the top byte as an unsigned value', () => {
    const { serial } = go([], SK(4, 'Serial.println(strip.Color(1, 2, 3, 4)); Serial.println(strip.Color(0, 0, 0, 255));'));
    expect(serial.trim().split(/\r?\n/)).toEqual(['67174915', '4278190080']);
  });
  it('setPixelColor(n, packed) keeps only the low 24 bits of RGB: the red byte is masked to 8 bits', () => {
    expect(rd(4, 'strip.setPixelColor(0, 0x1FF0000);')[0]).toEqual([255, 0, 0]);
    expect(rd(4, 'strip.setPixelColor(0, 300, 20, 400);')[0]).toEqual([44, 20, 144]);
  });
  it('setPixelColor ignores an index past the end and a negative one; the index is a uint16 (65537 is pixel 1)', () => {
    const p = rd(4, 'strip.setPixelColor(4, 9, 9, 9); strip.setPixelColor(-1, 9, 9, 9);');
    expect(p.length).toBe(4);
    expect(p.every((c) => c.every((v) => v === 0))).toBe(true);
    expect(rd(4, 'strip.setPixelColor(65537, 5, 6, 7);')[1]).toEqual([5, 6, 7]);
  });
  it('fill(c, first, count): a range, count 0 means to the end, a range past the end is clipped, first past the end does nothing', () => {
    const f = (a: string) => rd(6, `strip.fill(strip.Color(7,7,7)${a});`).map((c) => c[0]);
    expect(f(', 1, 2')).toEqual([0, 7, 7, 0, 0, 0]);
    expect(f(', 2, 0')).toEqual([0, 0, 7, 7, 7, 7]);
    expect(f(', 4, 10')).toEqual([0, 0, 0, 0, 7, 7]);
    expect(f(', 6, 1')).toEqual([0, 0, 0, 0, 0, 0]);
    expect(f(', 5')).toEqual([0, 0, 0, 0, 0, 7]);
  });
  it('getPixelColor returns the packed colour of a pixel, 0 out of range', () => {
    const { serial } = go([], SK(4, 'strip.setPixelColor(2, 1, 2, 3); Serial.println(strip.getPixelColor(2)); Serial.println(strip.getPixelColor(9));'));
    expect(serial.trim().split(/\r?\n/)).toEqual(['66051', '0']);
  });
  it.each(['updateLength(8)', 'setPin(5)', 'canShow()'])('%s is not implemented and says so on the Sim bus, naming the call', (call) => {
    const { e } = go([], SK(4, `strip.${call};`));
    expect(JSON.stringify(e.getProtocolEvents())).toContain(`Adafruit_NeoPixel.${call.split('(')[0]}`);
  });
});

// Brightness, ColorHSV, gamma32 and rainbow are written from the library's DOCUMENTED behaviour (Adafruit NeoPixel Uberguide / API
// description: brightness 0..255, hue 0..65535 round the colour wheel, gamma 2.6, rainbow(first_hue, reps, sat, val, gammify)), not from its
// code (the library is LGPL; no code, table or arithmetic was copied or translated). Accuracy label: generic-model. Not compared against the library or a real strip.
describe('NeoPixel setBrightness, ColorHSV, gamma32, rainbow (documented behaviour, generic-model)', () => {
  const px = (n: number, body: string) => go(['neopixel-ring-16'], SK(n, body)).px['neopixel-ring-16'];
  const ser = (body: string) => go([], SK(4, body)).serial.trim().split(/\r?\n/);
  const rgb = (v: number) => [(v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  it('ColorHSV: hue 0 is red, one third round the wheel is green, two thirds is blue; defaults are full saturation and value', () => {
    const [a, b, c] = ser('Serial.println(strip.ColorHSV(0)); Serial.println(strip.ColorHSV(21845)); Serial.println(strip.ColorHSV(43690));').map(Number);
    expect(rgb(a)).toEqual([255, 0, 0]);
    expect(rgb(b)[1]).toBe(255); expect(rgb(b)[0]).toBeLessThanOrEqual(1); expect(rgb(b)[2]).toBe(0);
    expect(rgb(c)[2]).toBe(255); expect(rgb(c)[0]).toBe(0); expect(rgb(c)[1]).toBeLessThanOrEqual(1);
  });
  it('ColorHSV: saturation 0 is grey of the given value, value 0 is black, the hue is a uint16 (65536 is red again), result is unsigned', () => {
    const r = ser('Serial.println(strip.ColorHSV(1234, 0, 200)); Serial.println(strip.ColorHSV(1234, 255, 0)); Serial.println(strip.ColorHSV(65536)); Serial.println(strip.ColorHSV(0, 255, 128));').map(Number);
    expect(rgb(r[0])).toEqual([200, 200, 200]); expect(r[1]).toBe(0); expect(rgb(r[2])).toEqual([255, 0, 0]);
    expect(rgb(r[3])[0]).toBeGreaterThanOrEqual(127); expect(rgb(r[3])[0]).toBeLessThanOrEqual(128);
  });
  it('ColorHSV mid-sector value: hue 8192 (45 degrees) at full sat and value is 255, 191, 0', () => {
    expect(rgb(Number(ser('Serial.println(strip.ColorHSV(8192, 255, 255));')[0]))).toEqual([255, 191, 0]);
  });
  it('gamma32: black and white are unchanged, each channel is darkened (gamma 2.6), channels are independent, the white byte of a WRGB colour is corrected too (the documented API says RGB or WRGB)', () => {
    const r = ser('Serial.println(strip.gamma32(0)); Serial.println(strip.gamma32(0xFFFFFF)); Serial.println(strip.gamma32(0x808080)); Serial.println(strip.gamma32(0xFF0000)); Serial.println(strip.gamma32(0x1000000));').map(Number);
    expect(r[0]).toBe(0); expect(r[1]).toBe(0xFFFFFF);
    const m = rgb(r[2]); expect(m[0]).toBe(m[1]); expect(m[1]).toBe(m[2]); expect(m[0]).toBeGreaterThanOrEqual(41); expect(m[0]).toBeLessThanOrEqual(44); // 255*(128/255)^2.6 = 42.5
    expect(r[3]).toBe(0xFF0000); expect(r[4]).toBe(0);
    const wr = Number(ser('Serial.println(strip.gamma32(0x80000000));')[0]) >>> 24; expect(wr).toBeGreaterThanOrEqual(41); expect(wr).toBeLessThanOrEqual(44);
    expect(Number(ser('Serial.println(strip.gamma32(0xFF000000));')[0])).toBe(0xFF000000);
  });
  it('setBrightness before setPixelColor scales each channel (255 = unchanged, 128 halves, 0 is black); getPixelColor and show see the scaled value', () => {
    expect(px(4, 'strip.setBrightness(255); strip.setPixelColor(0, 255, 100, 10);')[0]).toEqual([255, 100, 10]);
    expect(px(4, 'strip.setBrightness(128); strip.setPixelColor(0, 255, 100, 10);')[0]).toEqual([128, 50, 5]);
    expect(px(4, 'strip.setBrightness(0); strip.setPixelColor(0, 255, 100, 10);')[0]).toEqual([0, 0, 0]);
    expect(ser('strip.setBrightness(128); strip.setPixelColor(1, 255, 0, 0); Serial.println(strip.getBrightness());')).toEqual(['128']);
    expect(px(4, 'strip.setBrightness(128); strip.setPixelColor(1, 255, 0, 0);')[1]).toEqual([128, 0, 0]); // the pixel the strip shows stays scaled
  });
  it('setBrightness after pixels are set rescales them in place and is lossy: 255 down to 0 and back up does not restore the colour', () => {
    expect(px(4, 'strip.setPixelColor(0, 200, 100, 50); strip.setBrightness(128);')[0]).toEqual([100, 50, 25]);
    expect(px(4, 'strip.setPixelColor(0, 200, 100, 50); strip.setBrightness(0); strip.setBrightness(255);')[0]).toEqual([0, 0, 0]);
  });
  it('brightness applies to fill() and clear() keeps the brightness; a new strip starts at 255', () => {
    expect(px(4, 'strip.setBrightness(128); strip.fill(strip.Color(100, 100, 100)); ')[3]).toEqual([50, 50, 50]);
    expect(px(4, 'strip.setBrightness(128); strip.clear(); strip.setPixelColor(0, 100, 0, 0);')[0]).toEqual([50, 0, 0]);
    expect(ser('Serial.println(strip.getBrightness());')).toEqual(['255']);
  });
  it('setBrightness takes a uint8: 256 acts as 0 and 300 as 44', () => {
    expect(px(4, 'strip.setBrightness(256); strip.setPixelColor(0, 255, 255, 255);')[0]).toEqual([0, 0, 0]);
    expect(px(4, 'strip.setBrightness(300); strip.setPixelColor(0, 255, 0, 0);')[0][0]).toBe(Math.round(255 * 44 / 255));
  });
  it('rainbow(first_hue, reps, sat, val, gammify=false) spreads the wheel over the strip: 8 pixels start red, 45 degrees apart, pixel 4 is cyan', () => {
    const p = px(8, 'strip.rainbow(0, 1, 255, 255, false);');
    expect(p[0]).toEqual([255, 0, 0]); expect(p[1]).toEqual([255, 191, 0]); expect(p[4]).toEqual([0, 255, 255]);
  });
  it('rainbow covers every wheel sector: pixels 3, 5, 6, 7 of 8 are 135, 225, 270 and 315 degrees', () => {
    const p = px(8, 'strip.rainbow(0, 1, 255, 255, false);');
    expect(p[3]).toEqual([0, 255, 64]); expect(p[5]).toEqual([0, 64, 255]); expect(p[6]).toEqual([128, 0, 255]); expect(p[7]).toEqual([255, 0, 191]);
  });
  it('brightness rounds to the nearest value (10 at 200/255 is 8), setBrightness uses 8 bits, a negative hue wraps like a uint16', () => {
    expect(px(4, 'strip.setBrightness(200); strip.setPixelColor(0, 10, 0, 0);')[0][0]).toBe(8);
    expect(px(4, 'strip.setBrightness(511); strip.setPixelColor(0, 255, 0, 0);')[0][0]).toBe(255);
    const r = ser('Serial.println(strip.ColorHSV(-21845)); Serial.println(strip.ColorHSV(43691));');
    expect(r[0]).toBe(r[1]);
  });
  it('a new strip starts at brightness 255 even after another had a lower setting', () => {
    expect(ser('strip.setBrightness(10); Adafruit_NeoPixel s2(2, 7, NEO_GRB + NEO_KHZ800); s2.begin(); Serial.println(s2.getBrightness());')).toEqual(['255']);
  });
  it('rainbow reps=2 repeats the wheel twice; first_hue shifts it; no arguments is first_hue 0, reps 1, full sat and value, gammified', () => {
    const p2 = px(8, 'strip.rainbow(0, 2, 255, 255, false);');
    expect(p2[4]).toEqual(p2[0]); expect(p2[5]).toEqual(p2[1]);
    const sh = px(8, 'strip.rainbow(32768, 1, 255, 255, false);');
    expect(sh[0]).toEqual([0, 255, 255]);
    const dflt = px(8, 'strip.rainbow();');
    const gam = px(8, 'strip.rainbow(0, 1, 255, 255, true);');
    expect(dflt).toEqual(gam); expect(dflt[1][1]).toBeLessThan(191); expect(dflt[0]).toEqual([255, 0, 0]);
  });
  it('rainbow goes through the brightness setting', () => {
    expect(px(8, 'strip.setBrightness(128); strip.rainbow(0, 1, 255, 255, false);')[0]).toEqual([128, 0, 0]);
  });
  it('rainbow reps is an int8_t as documented: 256 acts as 0 (all pixels the first hue), 255 acts as -1 (reversed order), 128 acts as -128', () => {
    const p0 = px(7, 'strip.rainbow(0, 256, 255, 255, false);'); expect(p0.every((c) => c[0] === 255 && c[1] === 0 && c[2] === 0)).toBe(true);
    const rev = px(7, 'strip.rainbow(0, 255, 255, 255, false);'); const neg = px(7, 'strip.rainbow(0, -1, 255, 255, false);');
    expect(rev).toEqual(neg); expect(neg[1]).not.toEqual(px(7, 'strip.rainbow(0, 1, 255, 255, false);')[1]);
    expect(px(7, 'strip.rainbow(0, 129, 255, 255, false);')).toEqual(px(7, 'strip.rainbow(0, -127, 255, 255, false);'));
  });
  it('the static forms Adafruit_NeoPixel::ColorHSV and ::gamma32 work like the object forms', () => {
    const r = ser('Serial.println(Adafruit_NeoPixel::ColorHSV(0)); Serial.println(Adafruit_NeoPixel::gamma32(0xFFFFFF));').map(Number);
    expect(rgb(r[0])).toEqual([255, 0, 0]); expect(r[1]).toBe(0xFFFFFF);
  });
  it('none of these four calls raises an unsupported notice any more', () => {
    const { e } = go([], SK(4, 'strip.setBrightness(9); strip.ColorHSV(1); strip.gamma32(5); strip.rainbow();'));
    expect(JSON.stringify(e.getProtocolEvents())).not.toContain('Adafruit_NeoPixel.');
  });
});

describe('NeoPixel getPixelColor with a brightness set reads back about what was written (documented: not exactly)', () => {
  const rb = (b: number, r: number, g: number, bl: number) => rgbOf(Number(go([], SK(4, `strip.setBrightness(${b}); strip.setPixelColor(0, ${r}, ${g}, ${bl}); Serial.println(strip.getPixelColor(0));`)).serial.trim()));
  const rgbOf = (v: number) => [(v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  it('brightness 255 reads back exactly', () => { expect(rb(255, 200, 100, 50)).toEqual([200, 100, 50]); });
  it('brightness 50: (200,100,50) reads back about (195,95,45), within the 8-bit quantisation of the scaling', () => {
    const r = rb(50, 200, 100, 50); [200, 100, 50].forEach((v, i) => expect(Math.abs(r[i] - v)).toBeLessThanOrEqual(8));
    expect(r[0]).toBeGreaterThan(150); // not the scaled value 39
  });
  it('several brightness values: the readback stays within half a quantisation step (+1) of the written value', () => {
    for (const b of [1, 10, 64, 128, 200, 254]) {
      const r = rb(b, 200, 100, 50); const tol = Math.ceil(255 / b / 2) + 1;
      [200, 100, 50].forEach((v, i) => expect(Math.abs(r[i] - v), `b=${b} ch=${i}`).toBeLessThanOrEqual(tol));
    }
  });
  it('brightness 0 stores black and reads back 0 (nothing to recover)', () => { expect(rb(0, 200, 100, 50)).toEqual([0, 0, 0]); });
  it('the displayed pixel stays scaled while the readback is not', () => {
    const p = px16('strip.setBrightness(50); strip.setPixelColor(0, 200, 100, 50);'); expect(p[0]).toEqual([39, 20, 10]);
  });
});
const px16 = (body: string) => go(['neopixel-ring-16'], SK(16, body)).px['neopixel-ring-16'];

