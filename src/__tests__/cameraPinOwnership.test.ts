// A pin the camera owns while it is initialized cannot be driven: on the board the sensor holds the pad, so a digitalWrite
// there does nothing. The app used to move the pin anyway, which taught a behaviour the hardware does not have
// (ledger s3-cam-pins-shared-with-camera).
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const CAMERA_PIN = 5; // AI-Thinker Y2: a camera data pin on this board
const FREE_PIN = 2; // the on-board LED's pin, not part of the camera wiring

const sketch = (init: boolean) => `
#include "esp_camera.h"
#define CAMERA_MODEL_AI_THINKER
#include "camera_pins.h"
camera_config_t config;
void setup() {
  Serial.begin(115200);
  ${init ? `
  config.ledc_channel = LEDC_CHANNEL_0; config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM; config.pin_d1 = Y3_GPIO_NUM; config.pin_d2 = Y4_GPIO_NUM; config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM; config.pin_d5 = Y7_GPIO_NUM; config.pin_d6 = Y8_GPIO_NUM; config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM; config.pin_pclk = PCLK_GPIO_NUM; config.pin_vsync = VSYNC_GPIO_NUM; config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM; config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM; config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000; config.pixel_format = PIXFORMAT_JPEG; config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 12; config.fb_count = 1; config.fb_location = CAMERA_FB_IN_DRAM;
  Serial.printf("init=%d\\n", esp_camera_init(&config));
  ` : ''}
  pinMode(${CAMERA_PIN}, OUTPUT);
  pinMode(${FREE_PIN}, OUTPUT);
}
void loop() {
  digitalWrite(${CAMERA_PIN}, HIGH);
  digitalWrite(${FREE_PIN}, HIGH);
  delay(5);
}
`;

const runSketch = (init: boolean) => {
  const board = MCU_CATALOG.find((b) => b.kind === 'esp32-cam')!;
  const e = new SimulationEngine({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-cam', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: sketch(init) }] },
    components: [], wires: [],
  } as never);
  for (let i = 0; i < 20; i++) e.step(20);
  return { e, board, serial: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '' };
};

const cameraNotes = (e: SimulationEngine) => e.getProtocolEvents().filter((ev) => ev.summary.includes('owned by the camera'));

describe('camera pin ownership', () => {
  it('drops a drive on a camera pin while the camera is initialized, once per pin per run', () => {
    const { e, serial } = runSketch(true);
    expect(serial).toContain('init=0');
    const notes = cameraNotes(e);
    // loop() drives the pin every pass; the notice is deduped so the first one is the only one
    expect(notes).toHaveLength(1);
    expect(notes[0].summary).toBe(`GPIO${CAMERA_PIN} is owned by the camera`);
    expect(notes[0].detail).toContain('does nothing, as on the board');
    // the camera model publishes the pins it holds while it is on
    const camera = e.getPeripheralState().cameras['b'];
    expect(camera.initialized).toBe(true);
    expect(camera.ownedPins).toContain(CAMERA_PIN);
  });

  it('leaves every pin drivable when the camera was never initialized', () => {
    const { e } = runSketch(false);
    expect(cameraNotes(e)).toHaveLength(0);
    const camera = e.getPeripheralState().cameras['b'];
    expect(camera?.initialized ?? false).toBe(false);
    expect(camera?.ownedPins ?? []).toHaveLength(0);
  });
});
