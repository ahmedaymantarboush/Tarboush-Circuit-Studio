import { describe, expect, it } from 'vitest';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { CameraVisualState } from '../simulation/camera';
import { encodeBaselineJpeg } from '../simulation/jpegEncode';
import { probeBaselineJpeg } from './helpers/jpegProbe';
import { runSketch } from './helpers/boardSteps';
import type { TcsBoard } from '../types/circuit';

const SKETCH = (extra = '', pins = '') => `
#include "esp_camera.h"
#define CAMERA_MODEL_AI_THINKER
#include "camera_pins.h"
camera_config_t config;
int shots = 0;
void setup() {
  Serial.begin(115200);
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM; config.pin_d1 = Y3_GPIO_NUM; config.pin_d2 = Y4_GPIO_NUM; config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM; config.pin_d5 = Y7_GPIO_NUM; config.pin_d6 = Y8_GPIO_NUM; config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM; config.pin_pclk = PCLK_GPIO_NUM; config.pin_vsync = VSYNC_GPIO_NUM; config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM; config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM; config.pin_reset = RESET_GPIO_NUM;
  ${pins}
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_VGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  config.fb_location = CAMERA_FB_IN_DRAM;
  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) { Serial.printf("Camera init failed with error 0x%x\\n", err); return; }
  sensor_t * s = esp_camera_sensor_get();
  Serial.printf("PID=0x%x\\n", s->id.PID);
  s->set_framesize(s, FRAMESIZE_QVGA);
  ${extra}
}
void loop() {}
`;

function run(kind: string, code: string, ms = 50) {
  const def = getBoardDefinition(kind);
  const serial: string[] = [];
  const states: CameraVisualState[] = [];
  const board: TcsBoard = { id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] };
  const r = createBoardRunner(board, def, code, {
    onSerialOut: (t) => serial.push(t), onProtocolEvent: () => {}, readPinVoltage: () => 0, onCameraState: (s) => states.push(s),
  });
  r.step(ms);
  return { out: serial.join(''), states, last: states.at(-1) };
}

describe('PSRAM and the frame buffer', () => {
  const withoutDram = (code: string) => code.replace('  config.fb_location = CAMERA_FB_IN_DRAM;\n', '');

  it('a module with no PSRAM fails init when the config asks for a PSRAM frame buffer (the driver default)', () => {
    const r = run('esp32-cam', withoutDram(SKETCH()));
    // the driver's default fb_location is CAMERA_FB_IN_PSRAM, and the AI-Thinker module has none
    expect(r.out).toMatch(/Camera init failed with error 0x101/);
    expect(r.out).toMatch(/needs PSRAM, and this board has none/);
    expect(r.out).not.toMatch(/Detected OV2640 camera/);
  });

  it('the same sketch with CAMERA_FB_IN_DRAM initializes and detects the sensor', () => {
    const r = run('esp32-cam', SKETCH());
    expect(r.out).toMatch(/Detected OV2640 camera/);
    expect(r.out).toMatch(/PID=0x26/);
  });

  it('a module with PSRAM initializes on the driver default', () => {
    const r = run('esp32-s3-cam-n16r8', withoutDram(SKETCH()));
    expect(r.out).toMatch(/Detected OV2640 camera/);
    expect(r.out).not.toMatch(/0x101/);
  });
});

describe('ESP32-CAM virtual camera', () => {
  it('both camera boards declare a real sensor wiring', () => {
    const ai = getBoardDefinition('esp32-cam').camera!;
    expect(ai.pins).toMatchObject({ pwdn: 32, xclk: 0, siod: 26, sioc: 27, vsync: 25, href: 23, pclk: 22 });
    const s3 = getBoardDefinition('esp32-s3-cam-n16r8').camera!;
    expect(s3.pins).toMatchObject({ xclk: 15, siod: 4, sioc: 5, vsync: 6, href: 7, pclk: 13 });
    expect(getBoardDefinition('esp32-devkit-v1').camera).toBeUndefined();
  });

  it('init → sensor → capture works with the correct AI-Thinker pins', () => {
    const { out, last } = run('esp32-cam', SKETCH(`
      camera_fb_t * fb = esp_camera_fb_get();
      if (!fb) { Serial.println("Camera capture failed"); return; }
      Serial.printf("w=%d h=%d len=%d fmt=%d\\n", fb->width, fb->height, fb->len, fb->format);
      esp_camera_fb_return(fb);
    `));
    expect(out).toContain('Detected OV2640 camera');
    expect(out).toContain('PID=0x26');
    expect(out).toMatch(/w=320 h=240 len=\d{4,6} fmt=4/); // QVGA after set_framesize, JPEG
    expect(out).not.toContain('Camera capture failed');
    expect(last).toMatchObject({ initialized: true, width: 320, height: 240, format: 'JPEG', frames: 1, outstanding: 0 });
    expect(last!.lastFrameBytes).toBeGreaterThan(2000);
    expect(last!.lastFrameBytes).toBeLessThan(320 * 240); // JPEG is smaller than the raw luma plane
  });

  it('the synthetic JPEG frame is a decodable baseline JPEG, not zeros between an SOI and an EOI', () => {
    // A sketch that streams fb->buf over HTTP hands these bytes to a browser. The bytes used to be a JPEG header, zeros and an
    // EOI, which the simulator happily counted as a frame and no decoder could open.
    const jpeg = encodeBaselineJpeg(320, 240);
    const probe = probeBaselineJpeg(jpeg);
    expect(probe.width).toBe(320);
    expect(probe.height).toBe(240);
    expect(probe.components).toBe(3);
    expect(probe.sampling).toEqual([0x11, 0x11, 0x11]);
    expect(probe.huffmanTables).toEqual(['DC0:12', 'AC0:1']);
    expect(probe.endsWithEoi).toBe(true);
    // The picture is colour bars: the eight luma blocks of the first MCU row climb across the full bar range.
    // 320 wide is 40 blocks, and the frame is 8 bars, so every fifth luma block starts a new bar.
    const yBlocks = probe.blocks.filter(b => b.component === 0);
    const luma = [0, 1, 2, 3, 4, 5, 6, 7].map(i => yBlocks[i * (40 / 8)].level);
    expect(luma).toEqual([...luma].sort((a, b) => a - b)); // strictly ascending bars
    expect(new Set(luma).size).toBe(8);
    luma.forEach((level, i) => expect(Math.abs(level - (40 + (175 * i) / 7))).toBeLessThanOrEqual(3));
  });

  it('hands the sketch that same JPEG, at the sensor frame size', () => {
    const { out } = run('esp32-cam', SKETCH(`
      camera_fb_t * fb = esp_camera_fb_get();
      if (!fb) { Serial.println("Camera capture failed"); return; }
      Serial.printf("frame len=%d head=%02x%02x tail=%02x%02x\n", fb->len, fb->buf[0], fb->buf[1], fb->buf[fb->len - 2], fb->buf[fb->len - 1]);
      esp_camera_fb_return(fb);
    `));
    const expected = encodeBaselineJpeg(320, 240, { quality: 12 });
    expect(out).toContain(`frame len=${expected.length} head=ffd8 tail=ffd9`);
  });

  it('paces synthetic frames to the sensor rate instead of handing out one per call', () => {
    // 320x240 is 60 fps, so a tight loop cannot capture more than one new frame inside a frame interval.
    const { out, last } = run('esp32-cam', SKETCH(`
      for (int i = 0; i < 5; i++) {
        camera_fb_t * fb = esp_camera_fb_get();
        if (!fb) { Serial.println("Camera capture failed"); return; }
        Serial.printf("capture %d len=%d\n", i, fb->len);
        esp_camera_fb_return(fb);
      }
    `));
    expect(out).not.toContain('Camera capture failed');
    const lens = [...out.matchAll(/capture \d+ len=(\d+)/g)].map(m => m[1]);
    expect(lens).toHaveLength(5);
    expect(new Set(lens).size).toBe(1); // the same queued frame five times, not five frames
    expect(last!.frames).toBe(1);
    expect(last!.outstanding).toBe(0);
  });

  it('captures a new frame once the sensor interval has passed, driven in steps', () => {
    // Driven the way the UI drives the runner: a sketch's delay() only advances the clock when the run is stepped in pieces.
    const { out } = runSketch('esp32-cam', `
#include "esp_camera.h"
#define CAMERA_MODEL_AI_THINKER
#include "camera_pins.h"
camera_config_t config;
void setup() {
  Serial.begin(115200);
  config.pin_d0 = Y2_GPIO_NUM; config.pin_d1 = Y3_GPIO_NUM; config.pin_d2 = Y4_GPIO_NUM; config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM; config.pin_d5 = Y7_GPIO_NUM; config.pin_d6 = Y8_GPIO_NUM; config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM; config.pin_pclk = PCLK_GPIO_NUM; config.pin_vsync = VSYNC_GPIO_NUM; config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM; config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM; config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  config.fb_location = CAMERA_FB_IN_DRAM;
  if (esp_camera_init(&config) != ESP_OK) { Serial.println("Camera init failed"); return; }
  for (int i = 0; i < 3; i++) {
    camera_fb_t * fb = esp_camera_fb_get();
    if (!fb) { Serial.println("Camera capture failed"); return; }
    Serial.printf("F=%lu\n", (unsigned long)millis());
    esp_camera_fb_return(fb);
    delay(40);
  }
}
void loop() {}
`, { stepMs: 10, steps: 40 });
    const stamps = [...out.matchAll(/^F=(\d+)$/gm)].map(m => Number(m[1]));
    expect(out).not.toContain('Camera capture failed');
    expect(stamps).toHaveLength(3);
    // 40 ms apart, which is longer than one 60 fps interval, so each capture is a new frame
    for (let i = 1; i < stamps.length; i++) expect(stamps[i] - stamps[i - 1]).toBe(40);
  });

  it('accepts exactly the pixel formats the OV2640 driver accepts, and refuses the rest with -1', () => {
    // espressif/esp32-camera sensors/ov2640.c set_pixformat: RGB565, RGB888, YUV422, GRAYSCALE and JPEG are handled; every
    // other pixformat_t returns -1. The model used to take any value in range, so a sketch asking for RAW got a frame.
    const probe = (fmt: string) => run('esp32-cam', SKETCH(`Serial.printf("fmt result=%d\n", s->set_pixformat(s, ${fmt}));`));
    for (const ok of ['PIXFORMAT_RGB565', 'PIXFORMAT_YUV422', 'PIXFORMAT_GRAYSCALE', 'PIXFORMAT_JPEG', 'PIXFORMAT_RGB888']) {
      expect(probe(ok).out, ok).toContain('fmt result=0');
    }
    for (const bad of ['PIXFORMAT_YUV420', 'PIXFORMAT_RAW', 'PIXFORMAT_RGB444', 'PIXFORMAT_RGB555']) {
      const r = probe(bad);
      expect(r.out, bad).toContain('fmt result=-1');
      // and the format did not change underneath the sketch
      expect(r.last!.format, bad).toBe('JPEG');
    }
  });

  it('lets set_framesize take any size on a raw format, like the driver', () => {
    // The driver's set_framesize selects a sensor mode by size and returns 0 for every framesize_t; it has no per-format
    // size refusal. A raw frame too big for the buffer fails later, at the buffer, not here.
    const { out } = run('esp32-cam', SKETCH(`
      Serial.printf("pixfmt=%d\n", s->set_pixformat(s, PIXFORMAT_GRAYSCALE));
      Serial.printf("uxga=%d\n", s->set_framesize(s, FRAMESIZE_UXGA));
    `));
    expect(out).toContain('pixfmt=0');
    expect(out).toContain('uxga=0');
  });

  it('fails to probe (0x105) when SCCB / XCLK / PWDN pins are wrong, like the real driver', () => {
    for (const bad of ['config.pin_sccb_sda = 21;', 'config.pin_xclk = 21;', 'config.pin_pwdn = -1;']) {
      const { out, last } = run('esp32-cam', SKETCH('', bad));
      expect(out, bad).toContain('Camera probe failed with error 0x105');
      expect(out, bad).toContain('Camera init failed with error 0x105');
      expect(last!.initialized, bad).toBe(false);
      expect(last!.error, bad).toMatch(/Probe failed/);
    }
  });

  it('boards without a camera cannot init one', () => {
    const { out } = run('esp32-devkit-v1', SKETCH());
    expect(out).toContain('Camera init failed with error 0x105');
  });

  it('wrong data/sync pins init fine but never deliver a frame', () => {
    const { out, last } = run('esp32-cam', SKETCH(`
      camera_fb_t * fb = esp_camera_fb_get();
      if (!fb) { Serial.println("Camera capture failed"); return; }
    `, 'config.pin_d3 = 4;'));
    expect(out).toContain('Camera capture failed');
    expect(out).toContain('Failed to get the frame on time');
    expect(last!.error).toMatch(/data \/ VSYNC/);
  });

  it('starves when frame buffers are never returned', () => {
    const { out, last } = run('esp32-cam', SKETCH(`
      camera_fb_t * a = esp_camera_fb_get();
      camera_fb_t * b = esp_camera_fb_get();
      Serial.printf("first=%d second=%d\\n", a != 0, b != 0);
    `));
    expect(out).toContain('first=1 second=0');
    expect(last!.error).toMatch(/fb_return/);
  });

  it('works on the ESP32-S3-CAM with its own pin map via camera_pins macros', () => {
    const { out, last } = run('esp32-s3-cam-n16r8', SKETCH(`
      camera_fb_t * fb = esp_camera_fb_get();
      Serial.printf("len=%d\\n", fb->len);
      esp_camera_fb_return(fb);
    `));
    expect(out).toContain('Detected OV2640 camera');
    expect(last).toMatchObject({ initialized: true, frames: 1 });
  });

  it('JPEG size follows quality: lower q number = bigger file', () => {
    const size = (q: number) => run('esp32-cam', SKETCH(`s->set_quality(s, ${q});
      camera_fb_t * fb = esp_camera_fb_get(); esp_camera_fb_return(fb);`)).last!.lastFrameBytes;
    expect(size(5)).toBeGreaterThan(size(30));
    expect(size(30)).toBeGreaterThan(size(60));
  });
});

describe('camera starter template', () => {
  it('ships a capture sketch that works as-is on both camera boards', async () => {
    const { getStarterTemplatesForBoard } = await import('../catalog/mcuCatalog');
    for (const kind of ['esp32-cam', 'esp32-s3-cam-n16r8']) {
      const def = getBoardDefinition(kind);
      const t = getStarterTemplatesForBoard(def)[0];
      expect(t.id).toBe('camera-capture');
      const serial: string[] = [];
      const board: TcsBoard = { id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] };
      const r = createBoardRunner(board, def, t.code, { onSerialOut: (x) => serial.push(x), onProtocolEvent: () => {}, readPinVoltage: () => 0 });
      for (let i = 0; i < 40; i++) r.step(100);
      const out = serial.join('');
      expect(out, kind).toContain('Sensor PID=0x26');
      expect(out, kind).toMatch(/Frame 320x240, \d+ bytes/);
      expect(out, kind).not.toContain('capture failed');
    }
  });
});
