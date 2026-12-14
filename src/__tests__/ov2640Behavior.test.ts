import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { deriveCameraSpec } from '../simulation/camera';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

/** Uno + OV2640 breakout on the I2C pins. */
function unoProject(extraWires: TcsWire[] = [], code = ''): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [
      { id: 'cam', kind: 'ov2640-camera', x: 300, y: 0 },
      { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
    ],
    wires: [
      w('w1', ['uno', 'A4'], ['cam', 'SDATA']),
      w('w2', ['uno', 'A5'], ['cam', 'SCL']),
      w('w3', ['v5', 'OUT'], ['cam', 'VCC']),
      w('w4', ['gnd', 'GND'], ['cam', 'GND']),
      ...extraWires,
    ],
  };
}

const serialOf = (p: TcsProject, boardId = 'uno', ms = 300) => {
  const e = new SimulationEngine(p);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return e.getSerialLogs()[boardId] ?? '';
};

const SCAN = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } }
  Serial.println("done"); }
void loop() {}`;

describe('OV2640 SCCB slave on the wired I2C bus', () => {
  it('answers 0x30 when wired and powered', () => {
    const out = serialOf(unoProject([], SCAN));
    expect(out).toContain('found 0x30');
  });

  it('stays silent with PWDN high or with RESET wired low (module pulls apply when unwired)', () => {
    expect(serialOf(unoProject([w('w5', ['v5', 'OUT'], ['cam', 'PWDN'])], SCAN))).not.toContain('found 0x30');
    expect(serialOf(unoProject([w('w6', ['gnd', 'GND'], ['cam', 'RST'])], SCAN))).not.toContain('found 0x30');
    // unwired PWDN and RST: on-board pulls keep the sensor active (covered by the first test)
  });

  it('reads PID/VER/MID over Wire like the real sensor', () => {
    const code = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  Wire.beginTransmission(0x30); Wire.write(0xFF); Wire.write(1); Wire.endTransmission(); // sensor bank
  Wire.beginTransmission(0x30); Wire.write(0x0A); Wire.endTransmission();
  Wire.requestFrom(0x30, 1); Serial.print("pid=0x"); Serial.println(Wire.read(), HEX);
  Wire.beginTransmission(0x30); Wire.write(0x0B); Wire.endTransmission();
  Wire.requestFrom(0x30, 1); Serial.print("ver=0x"); Serial.println(Wire.read(), HEX);
  Wire.beginTransmission(0x30); Wire.write(0x1C); Wire.endTransmission();
  Wire.requestFrom(0x30, 1); Serial.print("midh=0x"); Serial.println(Wire.read(), HEX); }
void loop() {}`;
    const out = serialOf(unoProject([], code));
    expect(out).toContain('pid=0x26');
    expect(out).toContain('ver=0x42');
    expect(out).toContain('midh=0x7F');
  });
});

describe('OV2640 frame path with a wiring-derived spec', () => {
  // devkit GPIOs chosen for the wiring
  const MAP: Array<[string, string, number]> = [
    ['XCLK', 'GPIO21', 21], ['PCLK', 'GPIO22', 22], ['VSYNC', 'GPIO23', 23], ['HREF', 'GPIO19', 19],
    ['SDATA', 'GPIO18', 18], ['SCL', 'GPIO5', 5], ['PWDN', 'GPIO4', 4], ['RST', 'GPIO2', 2],
    ['D2', 'GPIO13', 13], ['D3', 'GPIO12', 12], ['D4', 'GPIO14', 14], ['D5', 'GPIO27', 27],
    ['D6', 'GPIO26', 26], ['D7', 'GPIO25', 25], ['D8', 'GPIO33', 33], ['D9', 'GPIO32', 32],
  ];

  function camProject(code: string): TcsProject {
    return {
      format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'esp',
      boards: [{ id: 'esp', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: code }] },
      components: [
        { id: 'cam', kind: 'ov2640-camera', x: 300, y: 0 },
        { id: 'v5', kind: 'power-5v', x: 0, y: 300 }, { id: 'gnd', kind: 'power-gnd', x: 0, y: 340 },
      ],
      wires: [
        w('wv', ['v5', 'OUT'], ['cam', 'VCC']),
        w('wg', ['gnd', 'GND'], ['cam', 'GND']),
        ...MAP.map(([partPin, boardPin], i) => w(`wc${i}`, ['esp', boardPin], ['cam', partPin])),
      ],
    };
  }

  const sketch = (override = '') => `#include "esp_camera.h"
camera_config_t config;
void setup() {
  Serial.begin(115200);
  config.ledc_channel = LEDC_CHANNEL_0; config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = 13; config.pin_d1 = 12; config.pin_d2 = 14; config.pin_d3 = 27;
  config.pin_d4 = 26; config.pin_d5 = 25; config.pin_d6 = 33; config.pin_d7 = 32;
  config.pin_xclk = 21; config.pin_pclk = 22; config.pin_vsync = 23; config.pin_href = 19;
  config.pin_sccb_sda = 18; config.pin_sccb_scl = 5;
  config.pin_pwdn = 4; config.pin_reset = 2;
  ${override}
  config.xclk_freq_hz = 20000000; config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA; config.jpeg_quality = 12; config.fb_count = 1;
  // this board has no PSRAM, and the driver's default frame buffer is PSRAM: the sketch has to ask for DRAM
  config.fb_location = CAMERA_FB_IN_DRAM;
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) { Serial.printf("Camera init failed with error 0x%x\\n", err); return; }
  sensor_t * s = esp_camera_sensor_get();
  Serial.printf("PID=0x%x\\n", s->id.PID);
  camera_fb_t * fb = esp_camera_fb_get();
  if (!fb) { Serial.println("Camera capture failed"); return; }
  Serial.printf("w=%d h=%d len=%d\\n", fb->width, fb->height, fb->len);
  esp_camera_fb_return(fb); }
void loop() {}`;

  it('deriveCameraSpec maps part pins to GPIOs through the wiring (d0..d7 = D2..D9)', () => {
    const spec = deriveCameraSpec(camProject(''), 'esp', getBoardDefinition('esp32-devkit-v1'))!;
    expect(spec.sensor).toBe('OV2640');
    expect(spec.pins).toMatchObject({ xclk: 21, pclk: 22, vsync: 23, href: 19, siod: 18, sioc: 5, pwdn: 4, reset: 2 });
    expect([spec.pins.d0, spec.pins.d1, spec.pins.d2, spec.pins.d3, spec.pins.d4, spec.pins.d5, spec.pins.d6, spec.pins.d7])
      .toEqual([13, 12, 14, 27, 26, 25, 33, 32]);
    expect(deriveCameraSpec(camProject(''), 'uno', getBoardDefinition('arduino-uno'))!.pins.xclk).toBe(-1); // not wired to that board
  });

  it('esp_camera_init probes OK with config matching the wiring, captures a frame', () => {
    const out = serialOf(camProject(sketch()), 'esp', 200);
    expect(out).toContain('Detected OV2640 camera');
    expect(out).toContain('PID=0x26');
    expect(out).toMatch(/w=320 h=240 len=\d+/);
  });

  it('fails 0x101 and names PSRAM when the config leaves the frame buffer in PSRAM on a board with none', () => {
    const out = serialOf(camProject(sketch().replace('  config.fb_location = CAMERA_FB_IN_DRAM;\n', '')), 'esp', 200);
    expect(out).toContain('Camera init failed with error 0x101');
    expect(out).toMatch(/needs PSRAM, and this board has none/);
    expect(out).not.toContain('Detected OV2640 camera');
  });

  it('fails 0x105 when the config pins do not match the wiring, like the real driver', () => {
    const out = serialOf(camProject(sketch('config.pin_xclk = 0;')), 'esp', 200);
    expect(out).toContain('Camera init failed with error 0x105');
  });
});
