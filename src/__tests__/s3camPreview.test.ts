import { describe, expect, it } from 'vitest';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { maxFpsFor } from '../services/hostCamera';
import type { CameraVisualState } from '../simulation/camera';
import type { TcsBoard } from '../types/circuit';

// Audit of the ESP32-S3-CAM (N16R8, Freenove / Keyestudio map) camera path: init pins, no-frame faults, buffer pool, preview labels.
const KIND = 'esp32-s3-cam-n16r8';

const sketch = (opts: { override?: string; fbCount?: number; format?: string; body?: string } = {}) => `
#include "esp_camera.h"
#define CAMERA_MODEL_ESP32S3_EYE
#include "camera_pins.h"
camera_config_t config;
void setup() {
  Serial.begin(115200);
  config.pin_d0 = Y2_GPIO_NUM; config.pin_d1 = Y3_GPIO_NUM; config.pin_d2 = Y4_GPIO_NUM; config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM; config.pin_d5 = Y7_GPIO_NUM; config.pin_d6 = Y8_GPIO_NUM; config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM; config.pin_pclk = PCLK_GPIO_NUM; config.pin_vsync = VSYNC_GPIO_NUM; config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM; config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM; config.pin_reset = RESET_GPIO_NUM;
  ${opts.override ?? ''}
  config.xclk_freq_hz = 20000000;
  config.pixel_format = ${opts.format ?? 'PIXFORMAT_JPEG'};
  config.frame_size = FRAMESIZE_VGA;
  config.jpeg_quality = 12;
  config.fb_count = ${opts.fbCount ?? 1};
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) { Serial.printf("init failed 0x%x\\n", err); return; }
  Serial.println("init ok");
  sensor_t * s = esp_camera_sensor_get();
  ${opts.body ?? ''}
}
void loop() {}
`;

function run(code: string, ms = 50) {
  const def = getBoardDefinition(KIND);
  const serial: string[] = [];
  const states: CameraVisualState[] = [];
  const board: TcsBoard = { id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] };
  const r = createBoardRunner(board, def, code, {
    onSerialOut: (t) => serial.push(t), onProtocolEvent: () => {}, readPinVoltage: () => 0, onCameraState: (s) => states.push(s),
  });
  r.step(ms);
  return { out: serial.join(''), last: states.at(-1) };
}

const GET_ONE = `camera_fb_t * fb = esp_camera_fb_get();
  if (!fb) { Serial.println("no frame"); return; }
  Serial.printf("frame %d %d %d\\n", fb->width, fb->height, fb->len);
  esp_camera_fb_return(fb);`;

describe('ESP32-S3-CAM camera preview audit', () => {
  it('board macros give the Freenove / S3-EYE map and a frame arrives', () => {
    const cam = getBoardDefinition(KIND).camera!;
    expect(cam.pins).toEqual({ pwdn: -1, reset: -1, xclk: 15, siod: 4, sioc: 5, d0: 11, d1: 9, d2: 8, d3: 10, d4: 12, d5: 18, d6: 17, d7: 16, vsync: 6, href: 7, pclk: 13 });
    const { out, last } = run(sketch({ body: GET_ONE }));
    expect(out).toContain('init ok');
    expect(out).toMatch(/frame 640 480 \d+/);
    expect(last).toMatchObject({ initialized: true, frames: 1, outstanding: 0, buffers: 1, width: 640, height: 480, format: 'JPEG' });
  });

  it.each([
    ['d0', 'config.pin_d0 = 1;'], ['d1', 'config.pin_d1 = 1;'], ['d2', 'config.pin_d2 = 1;'], ['d3', 'config.pin_d3 = 1;'],
    ['d4', 'config.pin_d4 = 1;'], ['d5', 'config.pin_d5 = 1;'], ['d6', 'config.pin_d6 = 1;'], ['d7', 'config.pin_d7 = 1;'],
    ['vsync', 'config.pin_vsync = 1;'], ['href', 'config.pin_href = 1;'], ['pclk', 'config.pin_pclk = 1;'],
  ])('wrong %s pin: init works, no frame, honest error', (_n, override) => {
    const { out, last } = run(sketch({ override, body: GET_ONE }));
    expect(out).toContain('init ok');
    expect(out).toContain('no frame');
    expect(last!.frames).toBe(0);
    expect(last!.error).toMatch(/data \/ VSYNC/);
  });

  it.each([
    ['sccb sda', 'config.pin_sccb_sda = 1;'], ['sccb scl', 'config.pin_sccb_scl = 1;'], ['xclk', 'config.pin_xclk = 1;'],
  ])('wrong %s pin: probe fails 0x105 and the preview stays off', (_n, override) => {
    const { out, last } = run(sketch({ override, body: GET_ONE }));
    expect(out).toContain('init failed 0x105');
    expect(last!.initialized).toBe(false);
    expect(last!.error).toMatch(/Probe failed/);
  });

  it('a held frame buffer starves a 1-buffer pool until fb_return', () => {
    const { out, last } = run(sketch({ body: `camera_fb_t * a = esp_camera_fb_get();
      camera_fb_t * b = esp_camera_fb_get();
      Serial.printf("a=%d b=%d\\n", a != 0, b != 0);
      esp_camera_fb_return(a);
      camera_fb_t * c = esp_camera_fb_get();
      Serial.printf("c=%d\\n", c != 0);` }));
    expect(out).toContain('a=1 b=0');
    expect(out).toContain('c=1');
    expect(last).toMatchObject({ buffers: 1, outstanding: 1 });
  });

  it('a 2-buffer pool serves two frames, then starves', () => {
    const { out, last } = run(sketch({ fbCount: 2, body: `camera_fb_t * a = esp_camera_fb_get();
      camera_fb_t * b = esp_camera_fb_get();
      camera_fb_t * c = esp_camera_fb_get();
      Serial.printf("a=%d b=%d c=%d\\n", a != 0, b != 0, c != 0);` }));
    expect(out).toContain('a=1 b=1 c=0');
    expect(last).toMatchObject({ buffers: 2, outstanding: 2 });
    expect(last!.error).toMatch(/fb_return/);
  });

  it('labels follow what the sketch set: RGB565 size, format name, no JPEG quality claim needed', () => {
    const { out, last } = run(sketch({ format: 'PIXFORMAT_RGB565', body: GET_ONE }));
    expect(out).toContain('frame 640 480 614400');
    expect(last).toMatchObject({ format: 'RGB565', width: 640, height: 480, lastFrameBytes: 614400 });
  });

  it('an out-of-range pixel format or frame size is refused, the state keeps its old values', () => {
    const { out, last } = run(sketch({ body: `Serial.printf("pf=%d fs=%d\\n", s->set_pixformat(s, 99), s->set_framesize(s, 99));` }));
    expect(out).toContain('pf=-1 fs=-1');
    expect(last).toMatchObject({ format: 'JPEG', width: 640, height: 480 });
  });

  it('the fps the preview prints follows the OV2640 datasheet steps', () => {
    expect(maxFpsFor('OV2640', 400, 296)).toBe(60); // CIF
    expect(maxFpsFor('OV2640', 800, 600)).toBe(30); // SVGA
    expect(maxFpsFor('OV2640', 1600, 1200)).toBe(15); // UXGA
  });
});
