import { describe, it, expect } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

/**
 * Per-board pinout verification. Every entry asserts the physical header pin
 * ORDER (top to bottom, per side), pin COUNT and pin functions against the
 * board maker's own documents; the source documents are recorded per part.
 * Standing rule (Ahmed, 2026-11-26): every catalog component gets this
 * treatment - extend this table part by part, with sources. Do not guess pins.
 */
const BOARD_PINOUTS: Record<
  string,
  { sources: string[]; left: string[]; right: string[]; labelOf?: Record<string, string> }
> = {
  // Espressif ESP32-S3-DevKitC-1 v1.1 user guide, J3 (left) and J1 (right) tables:
  // https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html
  // (v1.1 moves the RGB LED to GPIO38; v1.0 had it on GPIO48.)
  'esp32-s3-n16r8': {
    sources: [
      'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html',
      'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf',
    ],
    left: [
      '3V3', '3V3_2', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18',
      'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V', 'GND',
    ],
    right: [
      'GND2', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37',
      'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND3', 'GND4',
    ],
  },
  // Freenove ESP32-S3-WROOM board (FNK0085, sold as "ESP32-S3-CAM"): 20 pins per
  // header, NOT the 22-pin DevKitC-1 arrangement. Camera DVP occupies
  // 4-13/15-18 (CAMERA_MODEL_ESP32S3_EYE map), on-board microSD on 38-40,
  // user LED IO2, WS2812 flash IO48, native USB 19/20.
  'esp32-s3-cam-n16r8': {
    sources: [
      'https://github.com/Freenove/Freenove_ESP32_S3_WROOM_Board (ESP32S3_Pinout.png)',
      'https://www.tinkered.ai/components/esp32-s3-wroom-freenove (pin table)',
      'https://github.com/espressif/esp32-camera (camera_pins.h CAMERA_MODEL_ESP32S3_EYE)',
      'https://aloseed.com/it/esp32-s3-wroom-cam/ (header vs DevKitC-1 comparison, SD D0=40)',
    ],
    left: [
      '3V3', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18',
      'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V',
    ],
    right: [
      'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37',
      'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND',
    ],
  },
};

function board(kind: string) {
  const def = MCU_CATALOG.find((b) => b.kind === kind);
  if (!def) throw new Error(`board not in catalog: ${kind}`);
  return def;
}

describe('board pinouts match the maker documents (sources recorded per part)', () => {
  it('every entry cites at least one source', () => {
    for (const [kind, spec] of Object.entries(BOARD_PINOUTS)) {
      expect(spec.sources.length, `${kind} must cite a source`).toBeGreaterThan(0);
    }
  });

  for (const [kind, spec] of Object.entries(BOARD_PINOUTS)) {
    it(`${kind}: pin order, count and side match the documented header`, () => {
      const pins = board(kind).pins;
      const left = pins.filter((p) => p.side === 'left').sort((a, b) => a.offset - b.offset).map((p) => p.id);
      const right = pins.filter((p) => p.side === 'right').sort((a, b) => a.offset - b.offset).map((p) => p.id);
      expect(left).toEqual(spec.left);
      expect(right).toEqual(spec.right);
    });
  }

  it('esp32-s3-cam-n16r8: on-board peripherals documented on their pins (camera DVP, SD, LEDs, USB)', () => {
    const pins = board('esp32-s3-cam-n16r8').pins;
    const note = (gpio: number) => pins.find((p) => p.gpioNumber === gpio)?.strappingNote ?? '';
    // camera DVP (ESP32S3_EYE map): SIOD4 SIOC5 VSYNC6 HREF7 PCLK13 XCLK15 Y2..Y9=11,9,8,10,12,18,17,16
    for (const [gpio, fn] of [
      [4, 'SIOD'], [5, 'SIOC'], [6, 'VSYNC'], [7, 'HREF'], [13, 'PCLK'], [15, 'XCLK'],
      [11, 'Y2'], [9, 'Y3'], [8, 'Y4'], [10, 'Y5'], [12, 'Y6'], [18, 'Y7'], [17, 'Y8'], [16, 'Y9'],
    ] as const) {
      expect(note(gpio), `GPIO${gpio} should note camera ${fn}`).toContain(fn);
    }
    // microSD slot (SD_MMC 1-bit): CLK39 CMD38 D0 40
    expect(note(38)).toContain('SD');
    expect(note(39)).toContain('SD');
    expect(note(40)).toContain('SD');
    // user LED on IO2, WS2812 flash on IO48
    expect(note(2).toLowerCase()).toContain('led');
    expect(note(48).toLowerCase()).toContain('ws2812');
    // octal PSRAM reserved on 35/36/37 (N16R8)
    for (const g of [35, 36, 37]) expect(note(g).toLowerCase()).toContain('psram');
    // native USB on 19/20
    const label = (gpio: number) => pins.find((p) => p.gpioNumber === gpio)?.label ?? '';
    expect(label(19)).toContain('D-');
    expect(label(20)).toContain('D+');
  });

  it('esp32-s3-n16r8: octal PSRAM reservation noted (WROOM-1 N16R8)', () => {
    const pins = board('esp32-s3-n16r8').pins;
    for (const g of [35, 36, 37]) {
      expect((pins.find((p) => p.gpioNumber === g)?.strappingNote ?? '').toLowerCase()).toContain('psram');
    }
  });
});
